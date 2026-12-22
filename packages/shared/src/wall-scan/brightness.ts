import { sampleAt, contrastOf, medianOf, WIDTH } from './lightingSupport';

// Use the view with a stronger relative shadow as the reference when the
// scene and the target both get dimmer. If exposure changes in the opposite
// direction from local contrast, keep the original ordering.
export function dimmerSecond(a: Uint8Array, b: Uint8Array) {
  if (a.length !== WIDTH * WIDTH || b.length !== a.length) return false;
  const field: number[] = [],
    centre: number[] = [],
    near: number[] = [];
  for (let y = -68; y <= 68; y += 4)
    for (let x = -68; x <= 68; x += 4) {
      const i = (80 + y) * WIDTH + 80 + x;
      const value = contrastOf(sampleAt(b, i), sampleAt(a, i));
      if (x * x + y * y < 196) centre.push(value);
      else field.push(value);
      if (x * x + y * y >= 900 && x * x + y * y <= 2500) near.push(value);
    }
  const background = medianOf(field),
    target = medianOf(centre);
  return (
    background < 0 &&
    medianOf(near) < -0.03 &&
    target < -0.08 &&
    target < background + 0.05
  );
}

// A global tone curve can lift a dark patch more than the surrounding paint.
// Fit log(second) = intercept + slope * log(first) on the background only.
// Never change the pixels. The fit must also predict the held-out target.
export function exposureOnly(
  outsideA: number[],
  outsideB: number[],
  a: Uint8Array,
  b: Uint8Array,
  step: number
) {
  let sx = 0,
    sy = 0,
    xx = 0,
    xy = 0,
    yy = 0;
  const n = outsideA.length;
  for (let i = 0; i < n; i++) {
    const x = Math.log(sampleAt(outsideA, i) + 4),
      y = Math.log(sampleAt(outsideB, i) + 4);
    sx += x;
    sy += y;
    xx += x * x;
    xy += x * y;
    yy += y * y;
  }
  const variance = xx - (sx * sx) / n,
    covariance = xy - (sx * sy) / n;
  if (variance < n * 0.04 ** 2) return false;
  const slope = covariance / variance;
  if (
    slope < 0.55 ||
    slope > 1.8 ||
    yy - (sy * sy) / n - slope * covariance > n * 0.02 ** 2
  )
    return false;
  const intercept = (sy - slope * sx) / n;
  let coreError = 0,
    outerError = 0,
    coreCount = 0,
    outerCount = 0;
  for (let y = -48; y <= 48; y += 2)
    for (let x = -48; x <= 48; x += 2) {
      const r = x * x + y * y;
      if (r > 2500) continue;
      const i = (80 + y) * WIDTH + 80 + x;
      const err =
        Math.log(sampleAt(b, i + step) + 4) -
        intercept -
        slope * Math.log(sampleAt(a, i) + 4);
      if (r < 196) {
        coreError += err * err;
        coreCount++;
      } else {
        outerError += err * err;
        outerCount++;
      }
    }
  return (
    coreError < coreCount * 0.035 ** 2 && outerError < outerCount * 0.035 ** 2
  );
}
