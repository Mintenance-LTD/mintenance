// Extract the same measurements in the phone and offline training replay.
// Luminance previews are square 160px crops. Keep the mark near the centre.
const N = 160;
const mid = (values: number[]) =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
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
            const ax = a[i + 2 * axis]! - a[i - 2 * axis]!,
              bx = b[j + 2 * axis]! - b[j - 2 * axis]!;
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
  const best = candidates[0]!;
  const other = candidates.find(
    (c) => Math.max(Math.abs(c.dx - best.dx), Math.abs(c.dy - best.dy)) > 2
  )!;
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
for (let i = 1; i < 256; i++) bitCount[i] = bitCount[i >> 1]! + (i & 1);

function signature(frame: Uint8Array, i: number) {
  let bits = 0,
    mask = 0;
  for (let k = 0; k < directions.length; k++) {
    const d = directions[k]!;
    const delta = frame[i + d]! - frame[i - d]!;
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
      if (bitCount[code >> 8]! < 2) continue;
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
        const p = reference[k]!,
          q = codes[sites[k]! + step]!;
        const mask = (p & q) >> 8;
        const n = bitCount[mask]!;
        const v = n - 2 * bitCount[(p ^ q) & mask]!;
        const t = area[k]!;
        votes[t] = votes[t]! + v;
        support[t] = support[t]! + n;
        agree += v;
        total += n;
      }
      // Small patches with few common edges cannot establish a match.
      const local = votes.map((v, t) =>
        support[t]! >= 50 ? v / (support[t]! + 30) : 0
      );
      peaks.push({
        dx,
        dy,
        local,
        score: total >= 350 ? agree / (total + 140) : 0,
      });
    }
  peaks.sort((p, q) => q.score - p.score);
  const best = peaks[0]!;
  if (best.score < 0.32 || Math.max(Math.abs(best.dx), Math.abs(best.dy)) > 8)
    return null;
  const rival = [0, 0, 0, 0];
  for (const p of peaks) {
    if (Math.max(Math.abs(p.dx - best.dx), Math.abs(p.dy - best.dy)) <= 2)
      continue;
    if (best.score - p.score < 0.055) return null;
    for (let i = 0; i < 4; i++) rival[i] = Math.max(rival[i]!, p.local[i]!);
  }
  const strong = best.local.filter(
    (v, t) => v >= 0.29 && v - rival[t]! >= 0.035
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
      const p = frame[y * N + x]!;
      if (p < 12 || p > 244) centre++;
    }
  return clipped > frame.length * 0.38 || centre > total * 0.28;
}

export function lightFeatures(a: Uint8Array, b: Uint8Array): LightSample {
  if (a.length !== N * N || b.length !== N * N)
    throw new Error('Wrong lighting preview size');
  for (const frame of [a, b]) {
    let clipped = 0;
    for (const p of frame) if (p < 15 || p > 244) clipped++;
    if (clipped > frame.length * 0.38) return { reason: 'exposure' };
  }
  const primary = gradientOffset(a, b);
  const match = primary ?? textureOffset(a, b);
  if (!match) return { reason: 'align' };
  const { dx, dy } = match;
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
      const u = a[i]!,
        v = b[j]!;
      if (radius < 14) {
        if (u < 12 || v < 12) dark++;
        if (u > 244 || v > 244) glare++;
      }
      const change = Math.log((v + 4) / (u + 4));
      if (radius > 50) {
        far.push(change);
        outsideA.push(u);
        outsideB.push(v);
      }
      if (radius < 14) {
        core.push(change);
        first.push(u);
        last.push(v);
        if (radius < 10) {
          innerA.push(u);
          innerB.push(v);
        }
      } else if (radius < 30) ring.push(change);
    }
  if (dark + glare > 0.28 * core.length) return { reason: 'exposure' };
  const gain = mid(far),
    noise = mid(far.map((x) => Math.abs(x - gain)));
  const relief = mid(core) - gain;
  const delta = mid(ring) - gain;
  // A duplicate or an exposure-only edit cannot resolve a stationary mark.
  if (Math.abs(relief) < 0.075 && Math.abs(delta) < 0.075 && noise < 0.045)
    return { reason: 'unchanged' };
  const initial = Math.log((mid(outsideA) + 4) / (mid(first) + 4));
  const remaining = Math.log((mid(outsideB) + 4) / (mid(last) + 4));
  if (initial < 0.1) return { reason: 'centre' };
  if (noise > 0.19) {
    // Changing the light can brighten one side of a stationary wall. Require
    // a texture match plus consistent evidence from two contrast measures.
    const check = primary ? textureOffset(a, b) : match;
    const contrast = initial - remaining;
    const bright = relief > 0.24 && contrast > 0.24 && remaining < 0.12;
    const stable =
      Math.abs(relief) < 0.12 && Math.abs(contrast) < 0.09 && remaining > 0.18;
    if (
      noise > 0.36 ||
      !check ||
      Math.max(Math.abs(dx - check.dx), Math.abs(dy - check.dy)) > 1 ||
      !(bright || stable)
    )
      return { reason: 'uneven' };
  }
  const features = [
    relief,
    mean(core) - gain,
    delta,
    mean(ring) - gain,
    initial - remaining,
    core.filter((v) => v > gain + 0.17).length / core.length,
    ring.filter((v) => v > gain + 0.12).length / ring.length,
    mid(core.map((x) => Math.abs(x - gain - relief))),
    noise,
  ];
  const result = { features, dx, dy, gain, relief, remaining };
  if (primary && noise <= 0.19) return result;
  // For newly recovered pairs require agreement at a second spatial scale.
  // Shadow edges may cross the outer part of the target while its centre stays dark.
  const before = Math.log((mid(outsideA) + 4) / (mean(innerA) + 4));
  const after = Math.log((mid(outsideB) + 4) / (mean(innerB) + 4));
  const change = before - after;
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
