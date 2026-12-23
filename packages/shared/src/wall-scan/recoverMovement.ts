import { consensusOffset } from './consensusOffset';
import { registeredLevels } from './lightFeatures';
import { backgroundChange } from './texturedLighting';
import { WIDTH, contrastOf, medianOf } from './lightingSupport';

// A shadow boundary through the guide can leave the median nearly unchanged.
// Require a large lift on one side, extending into the surrounding ring,
// while the opposite side tracks the overall exposure at all three scales.
function sideLift(a: Uint8Array, b: Uint8Array, dx: number, dy: number) {
  const read = registeredLevels(a, b, dx, dy, undefined, true);
  if (
    !read.result ||
    read.initial < 0.2 ||
    read.noise >= 0.19 ||
    read.scatter >= 0.15
  )
    return null;
  const { gain, remaining, features } = read.result;
  if (
    remaining >= 0.1 ||
    read.initial - remaining < 0.2 ||
    (features[1] ?? 0) < 0.2 ||
    (features[3] ?? 0) < 0.15
  )
    return null;
  const step = dy * WIDTH + dx;
  const gains = Array.from({ length: 12 }, () => [] as number[]);
  for (let y = -29; y <= 29; y++)
    for (let x = -29; x <= 29; x++) {
      const r = x * x + y * y;
      if (!r || r >= 30 * 30) continue;
      const band = r < 8 * 8 ? 0 : r < 14 * 14 ? 4 : 8;
      const side = Math.abs(x) >= Math.abs(y) ? (x > 0 ? 0 : 2) : y > 0 ? 1 : 3;
      const i = (80 + y) * WIDTH + x + 80;
      gains[band + side]?.push(contrastOf(b[i + step] ?? 0, a[i] ?? 0) - gain);
    }
  const levels = gains.map((v) => medianOf(v));
  const supported = [0, 1, 2, 3].some((side) =>
    [0, 4, 8].every(
      (band) =>
        (levels[band + side] ?? 0) > 0.35 &&
        Math.abs(levels[band + ((side + 2) % 4)] ?? 1) < 0.1
    )
  );
  return supported
    ? { a, b, sample: read.result, status: 'changed' as const }
    : null;
}

export function recoverMovement(a: Uint8Array, b: Uint8Array) {
  const match = consensusOffset(a, b, 8);
  if (!match) return null;
  const { dx, dy } = match;
  const forward = sideLift(a, b, dx, dy),
    reverse = sideLift(b, a, -dx, -dy);
  if (!!forward === !!reverse) return null;
  const step = dy * WIDTH + dx;
  if (
    !backgroundChange(a, b, step, true) ||
    !backgroundChange(b, a, -step, true)
  )
    return null;
  return forward ?? reverse;
}
