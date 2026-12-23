import { sampleAt } from './lightingSupport';
// Last resort for low-contrast corners and trim. A lamp can reverse an edge's
// polarity without moving it. Match directions modulo 180 degrees, while
// preserving the original luminance samples for the lighting decision.
const SIDE = 160;
const SEARCH = 9;
const BORDER = SEARCH + 6; // five-pixel derivative plus one pixel of smoothing

function edgeField(frame: Uint8Array, scale: number) {
  const smooth = new Float32Array(frame.length);
  const x = new Float32Array(frame.length);
  const y = new Float32Array(frame.length);
  const power = new Float32Array(frame.length);
  for (let row = 1; row < SIDE - 1; row++) {
    for (let col = 1; col < SIDE - 1; col++) {
      const i = row * SIDE + col;
      let sum = 0;
      for (let j = i - SIDE; j <= i + SIDE; j += SIDE)
        sum +=
          sampleAt(frame, j - 1) + sampleAt(frame, j) + sampleAt(frame, j + 1);
      smooth[i] = sum / 9;
    }
  }
  // Subtract the slope over ten pixels from the slope over four. A linear
  // lighting ramp cancels, leaving local changes in the wall's appearance.
  function detail(i: number, d: number) {
    return (
      sampleAt(smooth, i + 2 * d) -
      sampleAt(smooth, i - 2 * d) -
      0.4 * (sampleAt(smooth, i + 5 * d) - sampleAt(smooth, i - 5 * d))
    );
  }
  for (let row = 6; row < SIDE - 6; row++) {
    for (let col = 6; col < SIDE - 6; col++) {
      const i = row * SIDE + col;
      const dx = detail(i, 1) * scale,
        dy = detail(i, SIDE) * scale;
      const length = Math.sqrt(dx * dx + dy * dy);
      if (length <= 1.5) continue;
      // Suppress quantisation noise and cap the influence of a bright window.
      const weight = (length - 1.5) / (Math.max(8, length) * length);
      x[i] = dx * weight;
      y[i] = dy * weight;
      power[i] =
        sampleAt(x, i) * sampleAt(x, i) + sampleAt(y, i) * sampleAt(y, i);
    }
  }
  return { x, y, power };
}

type EdgeField = ReturnType<typeof edgeField>;

// Leave the centre and a buffer around the measurement ring out of the fit.
function outsideRing(radius: number) {
  const regions = Array.from({ length: 4 }, () => [] as number[]);
  for (let y = BORDER; y < SIDE - BORDER; y += 2)
    for (let x = BORDER; x < SIDE - BORDER; x += 2) {
      if ((x - 80) ** 2 + (y - 80) ** 2 <= radius ** 2) continue;
      sampleAt(regions, Number(x >= 80) + 2 * Number(y >= 80)).push(
        y * SIDE + x
      );
    }

  return regions;
}
const outerRegions = outsideRing(40);
// At lower contrast include edges up to six pixels outside the ring.
// Even the widest derivative still misses the measured target.
const faintRegions = outsideRing(36);

function searchEdges(
  a: EdgeField,
  b: EdgeField,
  regions: number[][],
  limit: number
) {
  // These arrays are sampled millions of times on a rejected alignment.
  // Keep the typed-array reads together and check bounds in the same loop.
  const { x: ax, y: ay } = a;
  const { x: bx, y: by, power: bp } = b;
  const reference = regions.map((sites) =>
    sites.reduce((n, i) => n + sampleAt(a.power, i), 0)
  );
  const total = reference.reduce((u, v) => u + v, 0);
  if (total < 8) return null;
  const peaks = [];
  for (let dy = -limit; dy <= limit; dy++) {
    for (let dx = -limit; dx <= limit; dx++) {
      const step = dy * SIDE + dx;
      let agreement = 0,
        power = 0;
      const local = [];
      for (let t = 0; t < regions.length; t++) {
        const sites = sampleAt(regions, t);
        let dot = 0,
          energy = 0;
        for (let k = 0; k < sites.length; k++) {
          const i = sites[k];
          if (i === undefined) throw new RangeError('Missing edge site');
          const j = i + step;
          const x = ax[i],
            y = ay[i],
            u = bx[j],
            v = by[j],
            w = bp[j];
          if (
            x === undefined ||
            y === undefined ||
            u === undefined ||
            v === undefined ||
            w === undefined
          )
            throw new RangeError('Invalid edge sample index');
          dot += Math.abs(x * u + y * v);
          energy += w;
        }
        agreement += dot;
        power += energy;
        local.push(
          dot >= 4 ? dot / (Math.sqrt(sampleAt(reference, t) * energy) + 1) : 0
        );
      }
      const score = power >= 8 ? agreement / Math.sqrt(total * power) : 0;
      peaks.push({ dx, dy, score, local });
    }
  }
  peaks.sort((u, v) => v.score - u.score);
  const best = sampleAt(peaks, 0);
  // A peak on the boundary can be a larger movement outside the search.
  if (
    best.score < 0.55 ||
    Math.max(Math.abs(best.dx), Math.abs(best.dy)) >= SEARCH
  )
    return null;
  return { best, peaks };
}

// Only scale the alignment votes. Faint edges get 2.5x the relative
// derivative strength at a reference brightness of 180. Limit amplification
// in dim rooms, where a one-level change may be quantisation noise.
function edgeScale(frame: Uint8Array, faint: boolean) {
  const average = frame.reduce((sum, value) => sum + value, 0) / frame.length;
  const relative = 180 / average;
  return faint
    ? Math.min(4.5, 2.5 * relative)
    : Math.min(1.5, Math.max(1, relative));
}

export function edgeOffset(
  first: Uint8Array,
  second: Uint8Array,
  mode: 'standard' | 'relative' | 'faint' = 'standard'
) {
  const match = matchEdges(first, second, mode);
  if (match || mode !== 'standard') return match;
  // A dimmer exposure can drop one side's edges below the noise floor.
  // Try scaling just the alignment votes, with extra checks before using
  // this match independently of the faint-outline detector.
  return matchEdges(first, second, 'relative', true);
}

function matchEdges(
  first: Uint8Array,
  second: Uint8Array,
  mode: 'standard' | 'relative' | 'faint',
  independent = false
) {
  const regions = mode === 'faint' ? faintRegions : outerRegions;
  const faint = mode === 'faint';
  const scaleA = mode === 'standard' ? 1 : edgeScale(first, faint);
  const scaleB = mode === 'standard' ? 1 : edgeScale(second, faint);
  if (mode === 'relative' && scaleA === 1 && scaleB === 1) return null;
  const a = edgeField(first, scaleA),
    b = edgeField(second, scaleB);
  // Brightening weak edges can also strengthen a secondary peak next to
  // a displaced joint. Look four pixels farther for competing peaks only.
  // The 15px border keeps this search inside the zero-padded edge field.
  const limit = independent ? SEARCH + 4 : SEARCH;
  const forward = searchEdges(a, b, regions, limit);
  if (!forward) return null;
  const { best, peaks } = forward;
  const { dx, dy, local } = best;
  if (local.filter((score) => score > 0.5).length < 2) return null;

  // Require a distinct global peak. For a close contest, at least one
  // well-supported region must independently distinguish the same shift.
  const rivals = peaks.filter(
    (p) => Math.max(Math.abs(dx - p.dx), Math.abs(dy - p.dy)) > 2
  );
  const gap = best.score - sampleAt(rivals, 0).score;
  if (
    gap < 0.02 ||
    (gap < 0.06 &&
      !local.some(
        (score, t) =>
          score > 0.5 &&
          rivals.every((p) => score - sampleAt(p.local, t) > 0.04)
      ))
  )
    return null;

  // A single straight seam leaves movement along the seam undetermined.
  // Check that the matched edge directions span both axes (structure tensor).
  let xx = 0,
    xy = 0,
    yy = 0;
  for (const sites of regions) {
    for (const i of sites) {
      if (!a.power[i]) continue;
      const j = i + dy * SIDE + dx;
      const x = sampleAt(a.x, i),
        y = sampleAt(a.y, i);
      const w =
        Math.abs(x * sampleAt(b.x, j) + y * sampleAt(b.y, j)) /
        sampleAt(a.power, i);
      xx += w * x * x;
      xy += w * x * y;
      yy += w * y * y;
    }
  }
  const trace = xx + yy;
  if (trace < 14 || xx * yy - xy * xy < 0.055 * trace * trace) return null;
  const reverse = searchEdges(b, a, regions, limit)?.best;
  if (
    !reverse ||
    Math.max(Math.abs(dx + reverse.dx), Math.abs(dy + reverse.dy)) > 1
  )
    return null;
  if (independent) {
    // Require support across the scene or two strong anchors with a
    // clear lead, as when the ceiling occupies only the upper half.
    const broad = local.filter((s) => s > 0.5).length >= 3;
    const distinct = gap >= 0.08 && local.filter((s) => s > 0.65).length >= 2;
    if (
      (!broad && !distinct) ||
      Math.min(best.score, reverse.score) < 0.6 ||
      reverse.local.filter((s) => s > 0.6).length < 2
    )
      return null;
  }
  return { dx, dy };
}
