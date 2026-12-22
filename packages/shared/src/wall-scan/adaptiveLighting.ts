import { registeredLevels } from './lightFeatures';
import { WIDTH, contrastOf, medianOf } from './lightingSupport';

// Estimate the change in light on the background, withholding the guide and
// its rim. Work in log space so an exposure gain becomes an additive term.
// Each direction gets one vote, regardless of how much texture it contains.
function lightField(
  a: Uint8Array,
  b: Uint8Array,
  step: number,
  radius: number
) {
  const sites = [];
  for (let k = 0; k < 16; k++) {
    const theta = (Math.PI * k) / 8;
    const x = Math.round(radius * Math.cos(theta));
    const y = Math.round(radius * Math.sin(theta));
    const gains: number[] = [];
    for (let v = -6; v <= 6; v += 2)
      for (let u = -6; u <= 6; u += 2) {
        const i = (80 + y + v) * WIDTH + 80 + x + u;
        const p = a[i] ?? 0,
          q = b[i + step] ?? 0;
        if (Math.min(p, q) >= 16 && Math.max(p, q) <= 240)
          gains.push(contrastOf(q, p));
      }
    if (gains.length < 25) {
      sites.push(null);
      continue;
    }
    const gain = medianOf(gains);
    sites.push(
      medianOf(gains.map((g) => Math.abs(g - gain))) < 0.12
        ? { x, y, gain }
        : null
    );
  }
  // Opposite samples cancel a smooth slope at the centre. Their differences
  // constrain the horizontal and vertical slopes without using the target.
  const pairs = [];
  for (let k = 0; k < 8; k++) {
    const p = sites[k],
      q = sites[k + 8];
    if (p && q)
      pairs.push({
        x: p.x,
        y: p.y,
        level: (p.gain + q.gain) / 2,
        tilt: (p.gain - q.gain) / 2,
      });
  }
  if (pairs.length < 5) return null;
  const level = medianOf(pairs.map((p) => p.level));
  const slopesX: number[] = [],
    slopesY: number[] = [];
  // Use well-separated directions. A window in one sector should not steer
  // every estimate. The median rejects isolated changes in those directions.
  for (const p of pairs)
    for (const q of pairs) {
      const det = p.x * q.y - q.x * p.y;
      if (det < 0.6 * radius ** 2) continue;
      slopesX.push((p.tilt * q.y - q.tilt * p.y) / det);
      slopesY.push((p.x * q.tilt - q.x * p.tilt) / det);
    }
  if (!slopesX.length) return null;
  const sx = medianOf(slopesX),
    sy = medianOf(slopesY);
  const error = medianOf(
    pairs.map(
      (p) => Math.abs(p.level - level) + Math.abs(p.tilt - sx * p.x - sy * p.y)
    )
  );
  if (error > 0.26) return null;
  return { level, sx, sy, error };
}

// Measure the same pixels at several scales against the two independent
// backgrounds. Keep the raw contrasts alongside the locally corrected gain.
function regionChange(
  a: Uint8Array,
  b: Uint8Array,
  step: number,
  field: NonNullable<ReturnType<typeof lightField>>,
  inner: number,
  outer: number
) {
  const first: number[] = [],
    second: number[] = [],
    delta: number[] = [];
  for (let y = -outer; y <= outer; y += 2)
    for (let x = -outer; x <= outer; x += 2) {
      const r = x * x + y * y;
      if (r < inner ** 2 || r >= outer ** 2) continue;
      const i = (80 + y) * WIDTH + 80 + x;
      const p = a[i] ?? 0,
        q = b[i + step] ?? 0;
      if (Math.min(p, q) < 12 || Math.max(p, q) > 244) continue;
      first.push(p);
      second.push(q);
      delta.push(contrastOf(q, p) - field.sx * x - field.sy * y);
    }
  if (delta.length < (Math.PI * (outer ** 2 - inner ** 2)) / 6) return null;
  return {
    a: medianOf(first),
    b: medianOf(second),
    gain: medianOf(delta) - field.level,
  };
}

export function adaptiveReading(
  a: Uint8Array,
  b: Uint8Array,
  dx: number,
  dy: number
) {
  const raw = registeredLevels(a, b, dx, dy, undefined, true);
  if (!raw.result || raw.initial < 0.12) return null;
  const step = dy * WIDTH + dx;
  const near = lightField(a, b, step, 40),
    far = lightField(a, b, step, 60);
  if (!near || !far || Math.abs(near.level - far.level) > 0.27) return null;
  const core = regionChange(a, b, step, near, 0, 8);
  const rim = regionChange(a, b, step, near, 8, 14);
  const band = regionChange(a, b, step, far, 14, 24);
  const wall = regionChange(a, b, step, far, 30, 50);
  if (!core || !rim || !band || !wall) return null;

  const { initial, result } = raw;
  const { remaining, relief } = result;
  const before = contrastOf(wall.a, raw.targetA);
  const after = contrastOf(wall.b, raw.targetB);
  const innerBefore = contrastOf(medianOf(raw.outsideA), core.a);
  const innerAfter = contrastOf(medianOf(raw.outsideB), core.b);
  const wideDrop = initial - remaining;
  const localDrop = before - after;
  const innerDrop = innerBefore - innerAfter;
  const spread = Math.max(near.error, far.error);
  // The core and rim must move together. On a faint mark the same absolute
  // change consumes more of the available contrast, so cap it proportionally.
  const targetShift = Math.max(Math.abs(core.gain), Math.abs(rim.gain));
  const split = Math.abs(core.gain - rim.gain);
  if (
    Math.min(initial, remaining, innerBefore, innerAfter) > 0.12 &&
    Math.min(before, after) > 0.04 &&
    Math.max(Math.abs(wideDrop), Math.abs(innerDrop)) < 0.11 &&
    Math.max(
      Math.abs(localDrop),
      Math.abs(relief),
      targetShift,
      Math.abs(band.gain)
    ) < 0.18 &&
    Math.max(split, Math.abs(rim.gain - band.gain)) < 0.1 &&
    targetShift < Math.min(initial, remaining) / 3 &&
    spread < 0.15
  )
    return { a, b, sample: result, status: 'stable' as const };

  // A broad shadow may cover the nearer wall too. In that case require
  // a substantial drop against that wall, and clearance at both radii.
  const lift = Math.min(core.gain, rim.gain);
  if (
    initial < 0.14 ||
    innerBefore < 0.12 ||
    // A faint remainder is ambiguous when the contrast change itself is marginal.
    Math.min(wideDrop, innerDrop) <
      (Math.max(remaining, innerAfter) > 0.06 ? 0.18 : 0.15) ||
    relief < 0.035 ||
    localDrop < 0.04 ||
    band.gain < -0.04 ||
    split > 0.25 ||
    lift < 0.015 ||
    (before < 0.06 && localDrop < 0.12)
  )
    return null;
  if (
    Math.max(remaining, innerAfter, after) < 0.1 ||
    (Math.max(remaining, innerAfter) < 0.14 && after < 0.17 && lift > 0.08)
  )
    return { a, b, sample: result, status: 'changed' as const };
  if (
    Math.min(remaining, innerAfter, after) > 0.1 &&
    lift > 0.08 &&
    Math.min(localDrop, relief) > 0.14 &&
    Math.min(wideDrop, innerDrop) >
      Math.max(0.2, Math.min(remaining, innerAfter))
  )
    return { a, b, sample: result, status: 'mixed' as const };
  return null;
}

// A single median can hide a clearing centre surrounded by a darkening rim.
// For highly variable targets veto a persistent result only when the two
// regions move in opposite directions or one alone changes substantially.
export function splitResponse(
  a: Uint8Array,
  b: Uint8Array,
  dx: number,
  dy: number
) {
  const step = dy * WIDTH + dx;
  const field = lightField(a, b, step, 40);
  if (!field || field.error > 0.1) return false;
  const core = regionChange(a, b, step, field, 0, 6);
  const rim = regionChange(a, b, step, field, 10, 14);
  if (!core || !rim) return false;
  const opposing =
    Math.max(core.gain, rim.gain) > 0.15 &&
    Math.min(core.gain, rim.gain) < -0.15;
  const partial =
    Math.abs(core.gain - rim.gain) > 0.35 &&
    Math.min(Math.abs(core.gain), Math.abs(rim.gain)) < 0.05;
  return opposing || partial;
}
