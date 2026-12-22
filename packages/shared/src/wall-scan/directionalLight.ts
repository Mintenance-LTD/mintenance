import { registeredLevels } from './lightFeatures';
import { WIDTH, contrastOf, medianOf } from './lightingSupport';

// A lamp can reach just one side of a doorway. The brighter pixels may
// have no unlit counterparts at the same level in the reverse view.
// Look for a connected group of tiles with a consistent signed residual
// against a per-grey-level prediction. Omit the guide and its border.
function regionalShift(a: Uint8Array, b: Uint8Array, step: number, origin = 0) {
  const levels = Array.from({ length: 256 }, () => [] as number[]);
  const tiles: number[][] = [];
  const size = 14;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const tile: number[] = [];
      tiles.push(tile);
      if (Math.hypot(x - 6.5, y - 6.5) < 3.6) continue;
      for (let v = 10 + y * 10; v < 20 + y * 10; v++)
        for (let u = 10 + x * 10; u < 20 + x * 10; u++) {
          const i = WIDTH * v + u + origin,
            p = a[i] ?? 0,
            q = b[i + step] ?? 0;
          if (Math.min(p, q) < 16 || Math.max(p, q) > 240) continue;
          levels[p]?.push(q);
          tile.push(i);
        }
    }
  const expected = levels.map((v) => (v.length >= 16 ? medianOf(v) : 0));
  const votes = tiles.map((tile) => {
    const errors: number[] = [];
    for (const i of tile) {
      const e = expected[a[i] ?? 0],
        q = b[i + step] ?? 0;
      // Use a 1.5% noise floor, clamped to two to three grey levels.
      if (e) errors.push((q - e) / Math.max(2, Math.min(3, 0.015 * (e + 4))));
    }
    return errors.length >= 60 ? medianOf(errors) : 0;
  });
  let strength = 0;
  for (let y = 0; y < size - 1; y++)
    for (let x = 0; x < size - 1; x++) {
      const k = y * size + x;
      const group = [
        votes[k] ?? 0,
        votes[k + 1] ?? 0,
        votes[k + size] ?? 0,
        votes[k + size + 1] ?? 0,
      ].sort((p, q) => p - q);
      // At least three of four adjoining tiles must agree in sign.
      strength = Math.max(strength, group[1] ?? 0, -(group[2] ?? 0));
    }
  return strength;
}

export function regionalLight(a: Uint8Array, b: Uint8Array, step: number) {
  const f = regionalShift(a, b, step),
    r = regionalShift(b, a, -step);
  if (Math.max(f, r) >= 6) return true;
  // For smaller changes recheck the same physical tiles in reverse.
  // Try both lattices so choosing the other photo first changes nothing.
  if (!step) return Math.min(f, r) >= 1;
  return (
    (f >= 1 && regionalShift(b, a, -step, step) >= 1) ||
    (r >= 1 && regionalShift(a, b, step, -step) >= 1)
  );
}

// Compare the centre and rim with wall pixels along the same direction.
// This retains evidence from the illuminated side of a broad patch even
// when part of the near background is in shadow. Each direction votes once.
function wallDirections(a: Uint8Array, b: Uint8Array, step: number) {
  const groups = Array.from({ length: 4 }, () =>
    Array.from({ length: 16 }, () => ({
      first: [] as number[],
      second: [] as number[],
      gains: [] as number[],
    }))
  );
  for (let y = -68; y <= 68; y++)
    for (let x = -68; x <= 68; x++) {
      const r = x * x + y * y;
      if ((r >= 14 ** 2 && r < 30 ** 2) || r > 68 ** 2) continue;
      const i = 80 * WIDTH + 80 + y * WIDTH + x,
        p = a[i] ?? 0,
        q = b[i + step] ?? 0;
      if (Math.min(p, q) < 12 || Math.max(p, q) > 244) continue;
      const index = (Math.round((8 * Math.atan2(y, x)) / Math.PI) + 16) % 16;
      const zone = r < 8 ** 2 ? 0 : r < 14 ** 2 ? 1 : r < 48 ** 2 ? 2 : 3;
      const s = groups[zone]?.[index];
      if (!s) continue;
      s.first.push(p);
      s.second.push(q);
      s.gains.push(contrastOf(q, p));
    }
  const bands = groups.map((sectors, j) =>
    sectors.map((s) =>
      s.first.length < (j < 2 ? 6 : 100)
        ? null
        : {
            p: medianOf(s.first),
            q: medianOf(s.second),
            gain: medianOf(s.gains),
          }
    )
  );
  return bands.slice(2).map((wall) => {
    let retained = 0,
      steady = 0,
      lifted = 0,
      valid = 0;
    for (let k = 0; k < 16; k++) {
      const w = wall[k],
        core = bands[0]?.[k],
        rim = bands[1]?.[k];
      if (!w || !core || !rim) continue;
      valid++;
      const zones = [core, rim].map((s) => ({
        before: contrastOf(w.p, s.p),
        after: contrastOf(w.q, s.q),
        light: s.gain - w.gain,
      }));
      if (zones.every((v) => Math.min(v.before, v.after) > 0.1)) {
        retained++;
        if (
          zones.every(
            (v) =>
              Math.max(Math.abs(v.light), Math.abs(v.before - v.after)) < 0.12
          )
        )
          steady++;
      }
      if (
        zones.every(
          (v) => v.before > 0.1 && Math.min(v.light, v.before - v.after) > 0.08
        )
      )
        lifted++;
    }
    return { retained, steady, lifted, valid };
  });
}

export function directionalReading(
  a: Uint8Array,
  b: Uint8Array,
  dx: number,
  dy: number
) {
  const raw = registeredLevels(a, b, dx, dy, undefined, true);
  if (!raw.result || raw.initial < 0.15) return null;
  const { initial, result, noise, scatter } = raw;
  const { remaining, relief } = result;
  const depth = Math.min(initial, remaining),
    drop = initial - remaining;
  const persistent =
    depth > 0.16 &&
    Math.abs(drop) < Math.min(0.14, depth / 2) &&
    Math.abs(relief) < 0.18 &&
    scatter < 0.14 &&
    noise < 0.32;
  const partial =
    remaining > 0.18 &&
    drop > 0.26 &&
    drop > remaining &&
    relief > 0.2 &&
    noise < 0.32;
  if (!persistent && !partial) return null;
  const [near, far] = wallDirections(a, b, dy * WIDTH + dx);
  if (!near || !far || Math.min(near.valid, far.valid) < 12) return null;
  if (persistent) {
    const quiet =
      scatter < 0.075 &&
      Math.abs(relief) < 0.08 &&
      near.steady >= 4 &&
      far.steady >= 8 &&
      near.steady + far.steady >= 13 &&
      Math.max(near.lifted, far.lifted) <= 1;
    const deep =
      depth > 0.4 &&
      Math.abs(drop) < depth / 3 &&
      Math.min(near.retained, far.retained) >= 9 &&
      near.retained + far.retained >= 21;
    if (quiet || deep)
      return { a, b, sample: result, status: 'stable' as const };
  }
  if (
    partial &&
    // A single wall edge can mimic a partial lift along one side.
    // Require the core and rim to lift in every usable direction.
    near.lifted === near.valid &&
    far.lifted === far.valid &&
    Math.min(near.retained, far.retained) >= 4 &&
    near.retained + far.retained >= 11
  )
    return { a, b, sample: result, status: 'mixed' as const };
  return null;
}
