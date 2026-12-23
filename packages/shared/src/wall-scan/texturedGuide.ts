import { edgeOffset } from './edgeOffset';
import { registeredLevels } from './lightFeatures';
import { contrastOf, medianOf, sampleAt, WIDTH } from './lightingSupport';
import { backgroundChange } from './texturedLighting';
import { broadOffset, texturedOffset } from './texturedOffset';

// A window or doorway can change the background median without changing
// the spot. Count dark pixels only where the two aligned masks overlap.
function darkSupport(
  a: Uint8Array,
  b: Uint8Array,
  step: number,
  p: number,
  q: number,
  radius: number
) {
  let first = 0,
    second = 0,
    both = 0,
    count = 0;
  for (let y = 1 - radius; y < radius; y++)
    for (let x = 1 - radius; x < radius; x++) {
      if (x * x + y * y >= radius * radius) continue;
      const i = (80 + y) * WIDTH + 80 + x;
      const u = sampleAt(a, i),
        v = sampleAt(b, i + step);
      if (Math.min(u, v) < 12 || Math.max(u, v) > 244) continue;
      const left = contrastOf(p, u) > 0.12;
      const right = contrastOf(q, v) > 0.12;
      if (left) first++;
      if (right) second++;
      if (left && right) both++;
      count++;
    }
  if (count < 0.75 * Math.PI * radius ** 2) return { area: 0, retained: 0 };
  return { area: both / count, retained: both / Math.max(1, first, second) };
}

// Require contrast of the same polarity at two spacings throughout the
// guide and its rim. One seam or a smooth sweep of light gives few votes.
function detailSupport(
  a: Uint8Array,
  b: Uint8Array,
  step: number,
  radius: number
) {
  let first = 0,
    second = 0,
    both = 0,
    count = 0;
  for (let y = -21; y <= 21; y++)
    for (let x = -21; x <= 21; x++) {
      if (x * x + y * y >= 22 * 22) continue;
      const i = (80 + y) * WIDTH + 80 + x,
        j = i + step;
      for (const d of [radius, radius * WIDTH]) {
        const u = contrastOf(sampleAt(a, i + d), sampleAt(a, i - d));
        const v = contrastOf(sampleAt(b, j + d), sampleAt(b, j - d));
        if (Math.abs(u) > 0.12) first++;
        if (Math.abs(v) > 0.12) second++;
        if (u * v > 0 && Math.min(Math.abs(u), Math.abs(v)) > 0.12) both++;
        count++;
      }
    }
  return { area: both / count, retained: both / Math.max(1, first, second) };
}

function guideReading(
  a: Uint8Array,
  b: Uint8Array,
  dx: number,
  dy: number,
  liftOnly: boolean
) {
  const raw = registeredLevels(a, b, dx, dy, undefined, true);
  if (!raw.result || raw.noise < 0.15) return null;
  // Even a well-aligned wall can have a hard shadow across the guide.
  // As on the outer wall, reject a gap separating two substantial
  // populations of log gains. A split in either view vetoes a reading.
  const gains = [...raw.core].sort((u, v) => u - v);
  for (let i = Math.ceil(gains.length / 5); i < (4 * gains.length) / 5; i++)
    if (sampleAt(gains, i) - sampleAt(gains, i - 1) > 0.18)
      return 'split' as const;
  const { result, initial, outsideA, outsideB } = raw;
  const { remaining, relief } = result;
  const step = dy * WIDTH + dx;
  const p = medianOf(outsideA),
    q = medianOf(outsideB);
  const small = darkSupport(a, b, step, p, q, 9);
  const full = darkSupport(a, b, step, p, q, 14);
  if (
    Math.min(small.retained, full.retained) < 0.6 ||
    small.area < 0.5 ||
    full.area < 0.4
  )
    return null;
  const fine = detailSupport(a, b, step, 4),
    broad = detailSupport(a, b, step, 10);
  if (
    fine.area < 0.15 ||
    fine.retained < 0.35 ||
    broad.area < 0.3 ||
    broad.retained < 0.5
  )
    return null;
  // A large lift must leave a patch with strong overlap in both
  // disks. Require the change and the remaining edges independently.
  if (
    relief > 0.25 &&
    initial - remaining > 0.35 &&
    remaining > 0.14 &&
    Math.min(small.retained, full.retained, fine.retained, broad.retained) >
      0.75
  )
    return { a, b, sample: result, status: 'mixed' as const };
  if (
    liftOnly ||
    Math.abs(relief) > 0.3 ||
    Math.abs(initial - remaining) > 0.24
  )
    return null;
  // When the patch fills less than two thirds of the guide, a moving
  // shadow can uncover a substantial part of it while the same paint
  // texture remains. Require its footprint to hold at both radii.
  const whole =
    Math.min(initial, remaining) > Math.max(0.16, Math.abs(relief)) &&
    full.area >= 0.55 &&
    (full.area >= 2 / 3 || Math.min(small.retained, full.retained) >= 0.9);
  // A small dark feature may occupy only the inner disk. Here require
  // stronger detail at both scales and a deep contrast against the wall.
  const compact =
    Math.abs(relief) < 0.15 &&
    small.area > 0.6 &&
    Math.min(fine.retained, broad.retained) > 0.7 &&
    Math.min(
      contrastOf(p, medianOf(raw.innerA)),
      contrastOf(q, medianOf(raw.innerB))
    ) > 0.4;
  return whole || compact
    ? { a, b, sample: result, status: 'stable' as const }
    : null;
}

// A textured surface can have a different brightness distribution on each
// side. Compare ranks within the guide, and measure the paired log change
// separately from the difference between medians in the surrounding wall.
function band(
  a: Uint8Array,
  b: Uint8Array,
  step: number,
  inner: number,
  outer: number
) {
  const u: number[] = [],
    v: number[] = [],
    changes: number[] = [];
  let total = 0;
  for (let y = 1 - outer; y < outer; y++)
    for (let x = 1 - outer; x < outer; x++) {
      const radius = x * x + y * y;
      if (radius < inner * inner || radius >= outer * outer) continue;
      const i = (80 + y) * WIDTH + 80 + x;
      const p = sampleAt(a, i),
        q = sampleAt(b, i + step);
      total++;
      if (Math.min(p, q) < 16 || Math.max(p, q) > 240) continue;
      u.push(p);
      v.push(q);
      changes.push(contrastOf(q, p));
    }
  if (changes.length < 0.9 * total) return null;
  const before = medianOf([...u]),
    after = medianOf([...v]),
    gain = medianOf(changes);
  let darkA = 0,
    darkB = 0,
    both = 0;
  for (let i = 0; i < u.length; i++) {
    const p = sampleAt(u, i) < before,
      q = sampleAt(v, i) < after;
    if (p) darkA++;
    if (q) darkB++;
    if (p && q) both++;
  }
  return {
    before,
    after,
    gain,
    retained: both / Math.max(1, darkA, darkB),
    area: both / u.length,
  };
}

function ranking(a: Uint8Array, b: Uint8Array, step: number) {
  const inner = band(a, b, step, 0, 10),
    full = band(a, b, step, 0, 14);
  if (
    !inner ||
    !full ||
    Math.min(inner.retained, full.retained) < 0.7 ||
    Math.min(inner.area, full.area) < 0.3
  )
    return false;
  const near = band(a, b, step, 14, 30),
    far = band(a, b, step, 30, 50);
  if (!near || !far) return false;
  if (
    Math.max(...[inner, near, far].map((s) => Math.abs(s.gain - full.gain))) >
    0.06
  )
    return false;
  for (const s of [near, far]) {
    const p = contrastOf(s.before, full.before),
      q = contrastOf(s.after, full.after);
    if (Math.min(p, q) < 0.04 || Math.abs(p - q) > 0.1) return false;
  }
  return true;
}

function rankedReading(a: Uint8Array, b: Uint8Array, dx: number, dy: number) {
  const raw = registeredLevels(a, b, dx, dy);
  if (
    !raw.result ||
    raw.noise < 0.15 ||
    raw.noise > 0.3 ||
    raw.scatter > 0.15 ||
    Math.abs(raw.result.relief) > 0.15 ||
    Math.min(raw.initial, raw.result.remaining) < 0.08 ||
    Math.abs(raw.initial - raw.result.remaining) > 0.18
  )
    return null;
  const step = dy * WIDTH + dx;

  // Rank agreement alone can arise from the same paint grain under a
  // smooth shadow. Require repeated high-contrast detail at both scales.
  for (const d of [4, 10]) {
    const votes = detailSupport(a, b, step, d);
    if (votes.area < 0.2 || votes.retained < 0.4) return null;
  }
  if (!ranking(a, b, step)) return null;
  return { a, b, sample: raw.result, status: 'stable' as const };
}

export function texturedGuide(a: Uint8Array, b: Uint8Array, liftOnly: boolean) {
  const fine = texturedOffset(a, b);
  let match = fine;
  if (!match && !liftOnly) {
    const f = edgeOffset(a, b, 'faint'),
      r = edgeOffset(b, a, 'faint');
    if (f && r && f.dx === -r.dx && f.dy === -r.dy) match = f;
  }
  if (!match) return null;
  const { dx, dy } = match,
    step = dy * WIDTH + dx;
  const f = guideReading(a, b, dx, dy, liftOnly),
    r = guideReading(b, a, -dx, -dy, liftOnly);
  if (f === 'split' || r === 'split') return null;
  if (!f && !r && !liftOnly && fine) {
    // When the global threshold misses the patch, require two independent
    // motion estimates and an unchanged dark pattern against the local wall.
    const extra = rankedReading(a, b, dx, dy) ?? rankedReading(b, a, -dx, -dy);
    if (
      !extra ||
      !backgroundChange(a, b, step) ||
      !backgroundChange(b, a, -step)
    )
      return null;
    const broad = broadOffset(a, b);
    return broad && broad.dx === dx && broad.dy === dy ? extra : null;
  }
  if ((!f && !r) || (f && r && f.status !== r.status)) return null;
  if (!backgroundChange(a, b, step) || !backgroundChange(b, a, -step))
    return null;
  if (f && r) return f.sample.remaining < r.sample.remaining ? f : r;
  return f ?? r;
}
