import { localCorrection } from './localCorrection';
import { compactPatch } from './compactPatch';
import { retainedEdges } from './retainedEdges';
import { ceilingOutline } from './ceilingOutline';
import { cornerShadow } from './cornerShadow';
import { masonryOffset } from './masonryOffset';
import { texturedOffset } from './texturedOffset';
import { edgeOffset } from './edgeOffset';
import { exposureOnly } from './brightness';
import {
  flankContrast,
  pairedRims,
  sharedArc,
  sharedOutline,
  smoothPaint,
} from './faintOutline';
import { sampleAt, focusInGuide, localLightCheck } from './lightingSupport';

// Extract the same measurements in the phone and offline training replay.
// Luminance previews are square 160px crops. Keep the mark near the centre.
const N = 160;
const mid = (values: number[]) =>
  sampleAt(
    values.sort((a, b) => a - b),
    Math.floor(values.length / 2)
  );
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
export type LightFailure =
  'exposure' | 'align' | 'unchanged' | 'centre' | 'uneven';
export type LightSample =
  | { reason: LightFailure }
  | {
      features: number[];
      dx: number;
      dy: number;
      gain: number;
      relief: number;
      remaining: number;
      faint?: boolean;
      reversed?: true;
      spatial?: 'stable' | 'changed' | 'mixed';
      crossCheck?: 'stable' | 'changed' | 'uncertain';
    };

// Match background gradients outside the target, without penalising a global
// change in exposure. Ambiguous texture or excessive translation needs a retake.
function gradientOffset(a: Uint8Array, b: Uint8Array) {
  const candidates: { dx: number; dy: number; score: number }[] = [];
  for (let dy = -7; dy <= 7; dy++)
    for (let dx = -7; dx <= 7; dx++) {
      let aa = 0,
        bb = 0,
        ab = 0;
      for (let y = 11; y < 149; y += 4)
        for (let x = 11; x < 149; x += 4) {
          if (Math.max(Math.abs(x - 80), Math.abs(y - 80)) < 40) continue;
          const i = y * N + x,
            j = i + dy * N + dx;
          for (let axis = 1; axis <= N; axis *= N) {
            const ax = sampleAt(a, i + 2 * axis) - sampleAt(a, i - 2 * axis),
              bx = sampleAt(b, j + 2 * axis) - sampleAt(b, j - 2 * axis);
            ab += ax * bx;
            aa += ax * ax;
            bb += bx * bx;
          }
        }
      candidates.push({
        dx,
        dy,
        score: Math.min(aa, bb) < 20000 ? 0 : ab / Math.sqrt(aa * bb),
      });
    }
  candidates.sort((u, v) => v.score - u.score);
  const best = sampleAt(candidates, 0);
  const other = candidates.find(
    (c) => Math.max(Math.abs(c.dx - best.dx), Math.abs(c.dy - best.dy)) > 2
  );
  if (!other) return null;
  if (
    best.score < 0.65 ||
    best.score - other.score < 0.045 ||
    Math.max(Math.abs(best.dx), Math.abs(best.dy)) === 7
  )
    return null;
  return best;
}

// Directional comparisons on opposite sides of a pixel. Ignore weak contrast.
// The upper byte marks reliable directions and the lower byte stores polarity.
const directions = [1, N, N + 1, N - 1, 3, 3 * N, 3 * N + 3, 3 * N - 3];
const bitCount = new Uint8Array(256);
for (let i = 1; i < 256; i++)
  bitCount[i] = sampleAt(bitCount, i >> 1) + (i & 1);

function signature(frame: Uint8Array, i: number) {
  let bits = 0,
    mask = 0;
  for (let k = 0; k < directions.length; k++) {
    const d = sampleAt(directions, k);
    const delta = sampleAt(frame, i + d) - sampleAt(frame, i - d);
    if (Math.abs(delta) >= 4) mask |= 1 << k;
    if (delta > 0) bits |= 1 << k;
  }
  return (mask << 8) | bits;
}

// A single hard shadow can dominate a global gradient match. Search for a
// shared shift across separated parts of the background, excluding the target.
function textureOffset(a: Uint8Array, b: Uint8Array) {
  const codes = new Uint16Array(N * N);
  const sites: number[] = [],
    reference: number[] = [],
    area: number[] = [];
  for (let y = 3; y < N - 3; y++) {
    for (let x = 3; x < N - 3; x++) {
      const i = y * N + x;
      codes[i] = signature(b, i);
      if (x < 14 || y < 14 || x > 146 || y > 146 || (x - 2) % 4 || (y - 2) % 4)
        continue;
      if (Math.max(Math.abs(x - 80), Math.abs(y - 80)) < 40) continue;
      const code = signature(a, i);
      if (sampleAt(bitCount, code >> 8) < 2) continue;
      sites.push(i);
      reference.push(code);
      area.push(Number(x >= 80) + 2 * Number(y >= 80));
    }
  }
  if (sites.length < 75) return null;
  const peaks = [];
  for (let dy = -9; dy <= 9; dy++)
    for (let dx = -9; dx <= 9; dx++) {
      const step = dy * N + dx;
      const votes = [0, 0, 0, 0],
        support = [0, 0, 0, 0];
      let agree = 0,
        total = 0;
      for (let k = 0; k < sites.length; k++) {
        const p = sampleAt(reference, k),
          q = sampleAt(codes, sampleAt(sites, k) + step);
        const mask = (p & q) >> 8;
        const n = sampleAt(bitCount, mask);
        const v = n - 2 * sampleAt(bitCount, (p ^ q) & mask);
        const t = sampleAt(area, k);
        votes[t] = sampleAt(votes, t) + v;
        support[t] = sampleAt(support, t) + n;
        agree += v;
        total += n;
      }
      // Small patches with few common edges cannot establish a match.
      const local = votes.map((v, t) =>
        sampleAt(support, t) >= 50 ? v / (sampleAt(support, t) + 30) : 0
      );
      peaks.push({
        dx,
        dy,
        local,
        score: total >= 350 ? agree / (total + 140) : 0,
      });
    }
  peaks.sort((p, q) => q.score - p.score);
  const best = sampleAt(peaks, 0);
  if (best.score < 0.32 || Math.max(Math.abs(best.dx), Math.abs(best.dy)) > 8)
    return null;
  const rival = [0, 0, 0, 0];
  for (const p of peaks) {
    if (Math.max(Math.abs(p.dx - best.dx), Math.abs(p.dy - best.dy)) <= 2)
      continue;
    if (best.score - p.score < 0.055) return null;
    for (let i = 0; i < 4; i++)
      rival[i] = Math.max(sampleAt(rival, i), sampleAt(p.local, i));
  }
  const strong = best.local.filter(
    (v, t) => v >= 0.29 && v - sampleAt(rival, t) >= 0.035
  );
  return strong.length >= 2 && best.local.filter((v) => v > 0.16).length >= 3
    ? best
    : null;
}

export function insufficientLight(frame: Uint8Array) {
  if (frame.length !== N * N) throw new Error('Wrong lighting preview size');
  let clipped = 0,
    centre = 0,
    total = 0;
  for (const p of frame) if (p < 15 || p > 244) clipped++;
  for (let y = 68; y <= 92; y += 2)
    for (let x = 68; x <= 92; x += 2) {
      if (Math.hypot(x - 80, y - 80) >= 14) continue;
      total++;
      const p = sampleAt(frame, y * N + x);
      if (p < 12 || p > 244) centre++;
    }
  return clipped > frame.length * 0.38 || centre > total * 0.28;
}

// A gain change can break a long trace. A shorter outline must repeat
// at two scales when followed in both directions at the same offset.
function supportedOutline(a: Uint8Array, b: Uint8Array, step: number) {
  return (
    sharedOutline(a, b, step) ||
    (pairedRims(a, b, step) && pairedRims(b, a, -step))
  );
}

export function lightFeatures(a: Uint8Array, b: Uint8Array): LightSample {
  if (a.length !== N * N || b.length !== N * N)
    throw new Error('Wrong lighting preview size');
  for (const frame of [a, b]) {
    let clipped = 0;
    for (const p of frame) if (p < 15 || p > 244) clipped++;
    if (clipped > frame.length * 0.38) return { reason: 'exposure' };
  }
  let primary = gradientOffset(a, b);
  const checkNow = !primary || primary.score < 0.75;
  const texture = checkNow ? textureOffset(a, b) : null;
  // A moving shadow can pull a weak gradient peak away from the wall.
  // Only prefer directional texture when independent fine-detail blocks
  // confirm its exact shift in both directions. Remeasure at that shift.
  if (
    primary &&
    texture &&
    Math.max(
      Math.abs(primary.dx - texture.dx),
      Math.abs(primary.dy - texture.dy)
    ) > 1
  ) {
    const fine = texturedOffset(a, b);
    if (fine && fine.dx === texture.dx && fine.dy === texture.dy)
      primary = null;
  }
  let match = primary ?? texture ?? edgeOffset(a, b);
  if (!match && smoothPaint(a, 0)) {
    // A dim view can bury the fixed edges. A match from relative gradients
    // also needs an independently recognisable outline in the guide.
    match = edgeOffset(a, b, 'relative') ?? edgeOffset(a, b, 'faint');
    if (match && !supportedOutline(a, b, match.dy * N + match.dx)) match = null;
  }
  if (!match) {
    // A window can dominate one view. Any extra registration must also
    // have two moving edges and independent local contrast in the guide.
    const back = edgeOffset(b, a);
    const extra = back ? { dx: -back.dx, dy: -back.dy } : masonryOffset(a, b);
    if (!extra) return { reason: 'align' };
    const result = measureLighting(a, b, extra.dx, extra.dy, false, () => null);
    if (!('reason' in result) && result.spatial === 'mixed') return result;
    // On masonry the light on the wall can move in the opposite direction
    // to the exposure of the window. Only a reciprocal match allows us to
    // invert the same shift and check for the same two-sided mark.
    if (
      !back &&
      'reason' in result &&
      (result.reason === 'uneven' || result.reason === 'centre')
    ) {
      const inverse = measureLighting(
        b,
        a,
        -extra.dx,
        -extra.dy,
        false,
        () => null
      );
      if (!('reason' in inverse) && inverse.spatial === 'mixed')
        return { ...inverse, reversed: true };
    }
    return { reason: 'align' };
  }
  const { dx, dy } = match;
  const checkTexture = () => (checkNow ? texture : textureOffset(a, b));
  return measureLighting(a, b, dx, dy, !!primary, checkTexture);
}

// Check the same background with 2x2 averages when individual samples
// may straddle fine texture. Keep the original pixels for classification.
function blockDeviation(a: Uint8Array, b: Uint8Array, step: number) {
  const changes: number[] = [];
  const block = (f: Uint8Array, i: number) =>
    (sampleAt(f, i) +
      sampleAt(f, i + 1) +
      sampleAt(f, i + N) +
      sampleAt(f, i + N + 1)) /
    4;
  for (let y = 10; y < 150; y += 2)
    for (let x = 10; x < 150; x += 2) {
      if ((x - 80) ** 2 + (y - 80) ** 2 <= 50 ** 2) continue;
      const i = y * N + x;
      changes.push(Math.log((block(b, i + step) + 4) / (block(a, i) + 4)));
    }
  const gain = mid(changes);
  return mid(changes.map((v) => Math.abs(v - gain)));
}

// Shared raw measurements for both the normal comparison and the
// independently registered texture check. Never correct the input pixels.
export function registeredLevels(
  a: Uint8Array,
  b: Uint8Array,
  dx: number,
  dy: number,
  focus?: { x: number; y: number },
  checkWeakChange = false
) {
  const innerA: number[] = [],
    innerB: number[] = [];
  const far: number[] = [],
    core: number[] = [],
    ring: number[] = [],
    first: number[] = [],
    last: number[] = [],
    outsideA: number[] = [],
    outsideB: number[] = [];
  let dark = 0,
    glare = 0;
  for (let y = 10; y < 150; y += 2)
    for (let x = 10; x < 150; x += 2) {
      const radius = Math.hypot(x - 80, y - 80);
      const i = y * N + x,
        j = i + dy * N + dx;
      const u = sampleAt(a, i),
        v = sampleAt(b, j);
      const distance = focus
        ? Math.hypot(x - 80 - focus.x, y - 80 - focus.y)
        : radius;
      const change = Math.log((v + 4) / (u + 4));
      if (radius > 50) {
        far.push(change);
        outsideA.push(u);
        outsideB.push(v);
      }
      if (distance < (focus ? 8 : 14)) {
        if (u < 12 || v < 12) dark++;
        if (u > 244 || v > 244) glare++;
        core.push(change);
        first.push(u);
        last.push(v);
        if (distance < (focus ? 6 : 10)) {
          innerA.push(u);
          innerB.push(v);
        }
      } else if (radius >= 14 && radius < 30) ring.push(change);
    }
  if (dark + glare > 0.28 * core.length) return { reason: 'exposure' } as const;
  const gain = mid(far),
    noise = mid(far.map((x) => Math.abs(x - gain)));
  // A hard split can place more than half the background at one gain.
  // In that case the median deviation alone misses the second population.
  // mid() sorts far in place. Ignore the tails (small windows and highlights).
  for (let i = Math.ceil(far.length * 0.2); i < far.length * 0.8; i++)
    if (sampleAt(far, i) - sampleAt(far, i - 1) > 0.18)
      return { reason: 'uneven' } as const;
  const relief = mid(core) - gain;
  const delta = mid(ring) - gain;
  // A duplicate or an exposure-only edit cannot resolve a stationary mark.
  const weak =
    Math.abs(relief) < 0.075 && Math.abs(delta) < 0.075 && noise < 0.045;
  if (weak && !checkWeakChange) return { reason: 'unchanged' } as const;
  if (!focus && exposureOnly(outsideA, outsideB, a, b, dy * N + dx))
    return { reason: 'unchanged' } as const;
  const targetA = mid(first),
    targetB = mid(last);
  const initial = Math.log((mid(outsideA) + 4) / (targetA + 4));
  const remaining = Math.log((mid(outsideB) + 4) / (targetB + 4));
  const scatter = mid(core.map((x) => Math.abs(x - gain - relief)));
  const features = [
    relief,
    mean(core) - gain,
    delta,
    mean(ring) - gain,
    initial - remaining,
    core.filter((v) => v > gain + 0.17).length / core.length,
    ring.filter((v) => v > gain + 0.12).length / ring.length,
    scatter,
    noise,
  ];
  const result = { features, dx, dy, gain, relief, remaining };
  return {
    result,
    initial,
    innerA,
    innerB,
    targetA,
    targetB,
    outsideA,
    outsideB,
    core,
    scatter,
    noise,
  };
}

function measureLighting(
  a: Uint8Array,
  b: Uint8Array,
  dx: number,
  dy: number,
  primary: boolean,
  checkTexture: () => { dx: number; dy: number } | null,
  focus?: { x: number; y: number }
): LightSample {
  const readings = registeredLevels(a, b, dx, dy, focus);
  if (!readings.result) return readings;
  const {
    result,
    initial,
    innerA,
    innerB,
    targetA,
    targetB,
    outsideA,
    outsideB,
    core,
    scatter,
    noise,
  } = readings;
  const { features, gain, relief, remaining } = result;
  const step = dy * N + dx;
  // A sloping ceiling can divide the guide into regions lit from
  // different sides. Require two matching rims even if the brighter
  // interior occurs in the second photograph.
  if (
    !focus &&
    noise <= 0.2 &&
    scatter <= 0.2 &&
    Math.min(initial, remaining) < 0.1 &&
    ceilingOutline(a, b, step)
  )
    return { ...result, spatial: 'stable' };
  if (initial < 0.1) {
    // Very small marks on textured surfaces need finer registration
    // than a whole-guide measurement. Require independent agreement.
    if (
      !focus &&
      primary &&
      noise <= 0.3 &&
      scatter <= 0.15 &&
      Math.abs(relief) < 0.2 &&
      Math.abs(initial - remaining) < 0.08 &&
      compactPatch(a, b, step)
    ) {
      const check = checkTexture();
      if (check && check.dx === dx && check.dy === dy)
        return { ...result, spatial: 'stable' };
    }
    // Try just once, using the first photo. Never stack both fallbacks.
    const spot = !focus && noise <= 0.19 && focusInGuide(a, mid(outsideA));
    if (spot) return measureLighting(a, b, dx, dy, primary, checkTexture, spot);
    // A thin outline around a light interior can be lost in the median.
    // Keep it only if both views contain the same centred boundary.
    if (focus || noise > 0.19 || scatter > 0.06) return { reason: 'centre' };
    // When the far wall is sloping, check the nearby wall on both flanks.
    const darker =
      Math.min(initial, remaining) >= 0.02 ||
      (Math.min(initial, remaining) > 0 &&
        flankContrast(a, 0, targetA) >= 0.03 &&
        flankContrast(b, step, targetB) >= 0.03);
    if (!darker || !supportedOutline(a, b, step)) {
      // A narrow rim can enclose an interior as bright as the background.
      // Require ordinary registration and little relative brightness change.
      const arc =
        Math.max(Math.abs(initial), Math.abs(remaining), Math.abs(relief)) <
          0.1 &&
        (primary || !!checkTexture()) &&
        sharedArc(a, b, step);
      if (!arc) return { reason: 'centre' };
    }
  }
  let local: ReturnType<typeof localLightCheck> = null;
  if (noise > 0.19) {
    const check = checkTexture();
    if (
      noise > 0.36 ||
      (check && Math.max(Math.abs(dx - check.dx), Math.abs(dy - check.dy)) > 1)
    )
      return { reason: 'uneven' };
    const contrast = initial - remaining;
    // Require independent registration and strong residual contrast in
    // both views before trusting a less noisy background measurement.
    if (
      !focus &&
      primary &&
      check?.dx === dx &&
      check.dy === dy &&
      scatter <= 0.15 &&
      Math.min(initial, remaining) > 0.18 &&
      2 * Math.abs(contrast) < Math.min(initial, remaining) &&
      blockDeviation(a, b, step) <= 0.19
    )
      return result;
    const stable =
      Math.abs(relief) < 0.12 && Math.abs(contrast) < 0.09 && remaining > 0.18;
    // The background may include a differently lit window or a door.
    // Retain a mixed result only with a strong change across the target
    // and a repeated boundary measured against both adjacent wall faces.
    if (
      !focus &&
      scatter <= 0.09 &&
      relief > 0.2 &&
      contrast > 0.18 &&
      remaining > 0.06 &&
      sampleAt(features, 5) >= 0.8 &&
      retainedEdges(a, b, step)
    )
      return { ...result, spatial: 'mixed' };
    if (
      !focus &&
      scatter <= 0.16 &&
      relief > 0.1 &&
      contrast > 0.1 &&
      (cornerShadow(a, b, step) || localCorrection(a, b, step, 'changed'))
    )
      return { ...result, spatial: 'changed' };
    // A position match alone cannot establish that a shadow has lifted.
    const bright = relief > 0.24 && contrast > 0.24 && remaining < 0.12;
    if (check && bright) {
      if (
        !localLightCheck(
          a,
          b,
          dy * N + dx,
          targetA,
          targetB,
          gain + relief,
          remaining
        )
      )
        return { reason: 'uneven' };
    } else if (!check || !stable) {
      if (scatter > 0.09) return { reason: 'uneven' };
      local = localLightCheck(
        a,
        b,
        dy * N + dx,
        targetA,
        targetB,
        gain + relief
      );
      if (!local || local.before < 0.15) return { reason: 'uneven' };
      const brighter =
        relief > 0.24 &&
        contrast > 0.24 &&
        local.relief > 0.06 &&
        local.before - local.after > 0.08 &&
        core.filter((v) => v - gain > 0.15).length >= core.length * 0.85;
      const steady =
        stable &&
        local.after > 0.15 &&
        Math.abs(local.relief) < 0.1 &&
        Math.abs(local.before - local.after) < 0.09;
      if (!brighter && !steady) return { reason: 'uneven' };
    }
  }
  if (initial < 0.1) {
    return { ...result, faint: true, crossCheck: 'uncertain' };
  }
  if (primary && noise <= 0.19 && !focus) return result;
  // When one part of the guide brightens sharply and another barely
  // changes, the median can jump with the capture order. A marginal
  // registration needs either a clear majority of the target to brighten
  // or a comparable drop in the contrast against the background.
  if (
    remaining < 0.1 &&
    relief > 0.17 &&
    scatter > 0.15 &&
    sampleAt(features, 5) < 2 / 3 &&
    initial - remaining < (2 * relief) / 3
  )
    return { reason: 'centre' };
  // For newly recovered pairs require agreement at a second spatial scale.
  // Shadow edges may cross the outer part of the target while its centre stays dark.
  const before = Math.log((mid(outsideA) + 4) / (mean(innerA) + 4));
  const after = Math.log((mid(outsideB) + 4) / (mean(innerB) + 4));
  const change = before - after;
  if (local && relief > 0.24) {
    // Distinguish a remaining mark from a clearing shadow only when the
    // inner disk, the full target and the independent ring agree.
    const dark = Math.min(after, remaining, local.after) > 0.14;
    const clear = Math.max(after, remaining, local.after) < 0.1;
    return {
      ...result,
      crossCheck: change > 0.18 && (dark || clear) ? 'changed' : 'uncertain',
    };
  }
  return {
    ...result,
    crossCheck:
      Math.abs(change) < 0.13 && after > 0.12
        ? 'stable'
        : change > 0.18 && after < 0.15
          ? 'changed'
          : 'uncertain',
  };
}
