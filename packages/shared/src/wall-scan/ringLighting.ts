import { registeredLevels } from './lightFeatures';
import { WIDTH, contrastOf, medianOf } from './lightingSupport';

// Balance opposing directions within each ring. A bright window or a
// dark strip of trim can otherwise contribute most of the usable pixels.
function ringLevels(
  a: Uint8Array,
  b: Uint8Array,
  step: number,
  inner: number,
  outer: number
) {
  const p: number[] = [],
    q: number[] = [],
    gains: number[] = [];
  const sectors = Array.from({ length: 16 }, () => [] as number[]);
  const stride = outer <= 14 ? 1 : 2;
  for (let y = -outer; y <= outer; y += stride)
    for (let x = -outer; x <= outer; x += stride) {
      const r = x * x + y * y;
      if (r < inner * inner || r >= outer * outer) continue;
      const i = WIDTH * (80 + y) + 80 + x;
      const u = a[i] ?? 0,
        v = b[i + step] ?? 0;
      if (Math.min(u, v) < 12 || Math.max(u, v) > 244) continue;
      const gain = contrastOf(v, u);
      p.push(u);
      q.push(v);
      gains.push(gain);
      if (inner >= 24)
        sectors[(Math.round((Math.atan2(y, x) * 8) / Math.PI) + 16) % 16]?.push(
          gain
        );
    }
  if (
    p.length <
    (0.65 * Math.PI * (outer * outer - inner * inner)) / (stride * stride)
  )
    return null;
  const levels = {
    first: Math.log(medianOf(p) + 4),
    second: Math.log(medianOf(q) + 4),
  };
  if (inner < 24) return { ...levels, gain: medianOf(gains), error: 0 };
  const pairs: number[] = [];
  for (let k = 0; k < 8; k++) {
    const left = sectors[k],
      right = sectors[k + 8];
    if (left && right && left.length >= 12 && right.length >= 12)
      pairs.push((medianOf(left) + medianOf(right)) / 2);
  }
  if (pairs.length < 5) return null;
  const gain = medianOf(pairs);
  return {
    ...levels,
    gain,
    error: medianOf(pairs.map((v) => Math.abs(v - gain))),
  };
}

// A last check for a noisy or uneven background. Keep the original
// exposure, split-light and registration gates. Require the raw guide,
// paired pixel changes, and at least two wall distances to agree.
export function ringReading(
  a: Uint8Array,
  b: Uint8Array,
  dx: number,
  dy: number,
  raw = registeredLevels(a, b, dx, dy, undefined, true)
) {
  if (!raw.result || raw.initial < 0.14) return null;
  const { initial, result, noise, scatter } = raw;
  const { remaining, relief } = result;
  const step = dy * WIDTH + dx;
  const rings = alignedRings(a, b, step);
  if (!rings) return null;
  const { core, rim, near, middle, far } = rings;
  const wall = [near, middle, far];
  const error = medianOf(wall.map((t) => t.error));
  const levels = wall.map((t) => t.gain);
  if (error > 0.16 || Math.max(...levels) - Math.min(...levels) > 0.3)
    return null;
  const gain = medianOf(wall.map((t) => t.gain));
  const centre = core.gain - gain,
    border = rim.gain - gain;
  // Equal log weights stop the larger rim from drowning out the centre.
  const contrasts = wall.map((t) => {
    const before = t.first - (core.first + rim.first) / 2;
    const after = t.second - (core.second + rim.second) / 2;
    return { before, after, change: before - after };
  });
  const drop = initial - remaining;
  const depth = Math.min(initial, remaining);
  if (
    depth > 0.25 &&
    Math.abs(drop) < depth / 2 &&
    noise < 0.14 &&
    scatter < 0.1 &&
    error < 0.1 &&
    radialContrast(a, b, step) === 'stable'
  )
    return { a, b, sample: result, status: 'stable' as const };
  if (
    depth > 0.18 &&
    Math.abs(drop) < Math.min(0.14, depth * 0.45) &&
    noise < 0.14 &&
    scatter < 0.17 &&
    error < 0.13 &&
    Math.max(Math.abs(centre), Math.abs(border)) < 0.18 &&
    Math.abs(centre - border) < 0.14 &&
    contrasts.filter(
      (t) => Math.min(t.before, t.after) > 0.13 && Math.abs(t.change) < 0.13
    ).length >= 2
  )
    return { a, b, sample: result, status: 'stable' as const };
  if (
    drop < 0.19 ||
    relief < 0.05 ||
    Math.min(centre, border) < 0.01 ||
    Math.abs(centre - border) > 0.5 ||
    noise > 0.4
  )
    return null;
  const cleared = remaining < 0.1;
  if (
    !cleared &&
    (remaining < 0.11 || drop < 0.24 || drop < remaining || relief < 0.11)
  )
    return null;
  const support = contrasts.filter(
    (t) =>
      t.before > 0.1 &&
      t.change > 0.1 &&
      (cleared ? t.after < 0.13 : t.after > 0.1)
  );
  if (support.length < 2) return null;
  return {
    a,
    b,
    sample: result,
    status: cleared ? ('changed' as const) : ('mixed' as const),
  };
}

// Estimate a local contrast in each direction after cancelling a smooth
// lamp gradient. Each triplet is evenly spaced along one ray, so a linear
// slope in log intensity contributes zero. Require a rim at both scales.
function rayDepth(frame: Uint8Array, step: number, x: number, y: number) {
  function logLevel(radius: number) {
    const i =
      80 * WIDTH +
      80 +
      step +
      Math.round(x * radius) +
      WIDTH * Math.round(y * radius);
    let total = 0;
    for (let v = -2; v <= 2; v++)
      for (let u = -2; u <= 2; u++) total += frame[i + v * WIDTH + u] ?? 0;
    const level = total / 25;
    return level < 16 || level > 240 ? NaN : Math.log(level + 4);
  }
  return Math.min(
    2 * logLevel(27) - logLevel(11) - logLevel(43),
    2 * logLevel(30) - logLevel(14) - logLevel(46)
  );
}

export function radialContrast(a: Uint8Array, b: Uint8Array, step: number) {
  let retained = 0,
    faded = 0;
  for (let k = 0; k < 16; k++) {
    const x = Math.cos((k * Math.PI) / 8),
      y = Math.sin((k * Math.PI) / 8);
    const before = rayDepth(a, 0, x, y),
      after = rayDepth(b, step, x, y);
    if (Math.min(before, after) > 0.25 && Math.abs(before - after) < 0.12)
      retained++;
    if (after > 0.14 && before - after > 0.2) faded++;
  }
  // A single architectural edge cannot surround three quarters of the guide.
  if (retained >= 12) return 'stable';
  if (faded >= 12) return 'mixed';
  return null;
}

function alignedRings(a: Uint8Array, b: Uint8Array, step: number) {
  const core = ringLevels(a, b, step, 0, 8),
    rim = ringLevels(a, b, step, 8, 14);
  const near = ringLevels(a, b, step, 24, 34),
    middle = ringLevels(a, b, step, 34, 48),
    far = ringLevels(a, b, step, 48, 68);
  if (!core || !rim || !near || !middle || !far) return null;
  return { core, rim, near, middle, far };
}

// A broad shadow can brighten the area right around the guide too.
// Require the lift to extend beyond the guide into both neighbouring
// rings. A spot of light concentrated on the target is ambiguous.
export function broadLift(
  a: Uint8Array,
  b: Uint8Array,
  dx: number,
  dy: number
) {
  const raw = registeredLevels(a, b, dx, dy, undefined, true);
  if (
    !raw.result ||
    raw.initial <= 0.2 ||
    raw.noise >= 0.19 ||
    raw.scatter >= 0.05
  )
    return null;
  const { remaining, relief } = raw.result;
  if (remaining >= 0.1 || relief <= 0.03 || raw.initial - remaining <= 0.15)
    return null;
  const step = dy * WIDTH + dx;
  const rings = alignedRings(a, b, step);
  if (!rings) return null;
  const { core, rim, near, middle, far } = rings;
  const surrounding = Math.min(near.gain, middle.gain);
  if (
    Math.max(core.gain, rim.gain) - surrounding > 0.05 ||
    surrounding - far.gain < 0.05
  )
    return null;
  for (const part of [core, rim]) {
    const before = far.first - part.first;
    const after = far.second - part.second;
    if (
      before <= 0.15 ||
      after >= 0.12 ||
      before - after <= 0.08 ||
      part.gain - far.gain <= 0.03
    )
      return null;
  }
  const target = Math.log(raw.targetB + 4);
  if (Math.max(near.second, middle.second) - target < 0.1)
    return { a, b, sample: raw.result, status: 'changed' as const };
  if (Math.min(near.second, middle.second) - target > 0.14)
    return { a, b, sample: raw.result, status: 'mixed' as const };
  return null;
}
