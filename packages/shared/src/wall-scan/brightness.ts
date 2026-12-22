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

// Under a uniform exposure change, independent sensor noise can defeat
// a pixel-by-pixel tone fit. A real change of light should survive
// averaging neighbouring pixels. Keep the tile grid inside the overlap.
export function uniformGain(a: Uint8Array, b: Uint8Array, step: number) {
  let pixels = 0,
    tiles = 0,
    sum = 0,
    squares = 0,
    tileSquares = 0;
  let low = Infinity,
    high = -Infinity;
  for (let y = 14; y < WIDTH - 14; y += 12)
    for (let x = 14; x < WIDTH - 14; x += 12) {
      let n = 0,
        total = 0,
        energy = 0;
      for (let row = y; row < y + 12; row++)
        for (let col = x; col < x + 12; col++) {
          const i = row * WIDTH + col;
          const p = sampleAt(a, i),
            q = sampleAt(b, i + step);
          if (p < 16 || q < 16 || p > 240 || q > 240) continue;
          const change = Math.log(q / p);
          total += change;
          energy += change * change;
          n++;
        }
      if (n < 80) continue;
      const mean = total / n;
      low = Math.min(low, mean);
      high = Math.max(high, mean);
      // A localised change should be kept even on a noisy background.
      if (high - low >= 0.18) return false;
      tiles++;
      pixels += n;
      sum += total;
      squares += energy;
      tileSquares += n * mean * mean;
    }
  if (tiles < 90) return false;
  const mean = sum / pixels;
  const variance = squares / pixels - mean * mean;
  const spatial = tileSquares / pixels - mean * mean;
  // At most 2% RMS spatial variation and a quarter of the pixel RMS.
  return (
    Math.max(high - mean, mean - low) < 0.09 &&
    spatial < 0.02 ** 2 &&
    spatial < variance / 16
  );
}
