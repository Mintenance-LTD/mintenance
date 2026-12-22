import { sampleAt, WIDTH } from './lightingSupport';

// A small mark near a window can occupy much less than half of the guide.
// Compare ranks in each exposure independently after suppressing grain.
function patchLevels(frame: Uint8Array, offset: number) {
  const field = new Float32Array(64 * 64),
    guide: number[] = [];
  for (let y = -32; y < 32; y++)
    for (let x = -32; x < 32; x++) {
      const i = (80 + y) * WIDTH + 80 + x + offset;
      let sum = 0;
      for (let j = i - WIDTH; j <= i + WIDTH; j += WIDTH)
        sum +=
          sampleAt(frame, j - 1) + sampleAt(frame, j) + sampleAt(frame, j + 1);
      field[(y + 32) * 64 + x + 32] = sum / 9;
      if (x * x + y * y < 14 * 14) guide.push(sum / 9);
    }
  guide.sort((p, q) => p - q);
  const low = sampleAt(guide, guide.length >> 3);
  if (low < 30 || low > 0.88 * sampleAt(guide, guide.length >> 1)) return null;
  return { field, low };
}

// Require a single connected patch in the darkest eighth of BOTH guides.
// Reject straight joints, dark rectangles, clipped or off-guide patches
// and edges that only match at a single point.
export function compactPatch(a: Uint8Array, b: Uint8Array, step: number) {
  const u = patchLevels(a, 0),
    v = patchLevels(b, step);
  if (!u || !v) return false;
  const mask = new Uint8Array(64 * 64);
  for (let i = 0; i < mask.length; i++)
    if (sampleAt(u.field, i) <= u.low && sampleAt(v.field, i) <= v.low)
      mask[i] = 1;
  const neighbours = [-65, -64, -63, -1, 1, 63, 64, 65];
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== 1) continue;
    const points = [i];
    mask[i] = 2;
    let inside = 0,
      xs = 0,
      ys = 0,
      left = 32,
      top = 32,
      right = -32,
      bottom = -32;
    for (let k = 0; k < points.length; k++) {
      const j = sampleAt(points, k),
        x = (j % 64) - 32,
        y = (j >> 6) - 32;
      if (x * x + y * y < 196) inside++;
      xs += x;
      ys += y;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      if (x === -32 || y === -32 || x === 31 || y === 31) continue;
      for (const d of neighbours)
        if (mask[j + d] === 1) {
          mask[j + d] = 2;
          points.push(j + d);
        }
    }
    // At least two thirds of the ~76 pixels in that eighth must agree.
    if (inside < 51) continue;
    const n = points.length,
      w = right - left + 1,
      h = bottom - top + 1;
    if (
      Math.hypot(xs / n, ys / n) >= 14 ||
      left < -26 ||
      right > 26 ||
      top < -26 ||
      bottom > 26 ||
      Math.min(w, h) < 7 ||
      Math.max(w, h) > 24 ||
      n < 0.35 * w * h ||
      n > 0.8 * w * h
    )
      continue;
    // Sample just across each boundary. The patch has to stand out on
    // all sides in both exposures, including the side facing the wall.
    const enclosed = [-1, 1, -64, 64].every((d) => {
      let edges = 0,
        strong = 0;
      for (const j of points) {
        if (mask[j + d] !== 0) continue;
        edges++;
        for (let r = 3; r <= 5; r++) {
          if (
            sampleAt(u.field, j + r * d) > sampleAt(u.field, j) * 1.12 &&
            sampleAt(v.field, j + r * d) > sampleAt(v.field, j) * 1.12
          ) {
            strong++;
            break;
          }
        }
      }
      return strong * 2 >= edges;
    });
    if (enclosed) return true;
  }
  return false;
}
