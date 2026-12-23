import { sampleAt } from './lightingSupport';
import { insufficientLight } from './lightFeatures';
import { orderedLighting } from './comparison';
import type { WallCrop } from './autoCrop';

export const GRID = 160;

// Score the unmodified samples. Never brighten pixels to bypass the exposure check.
export function frameQuality(pixels: Uint8Array) {
  const clipped = insufficientLight(pixels);
  let shadows = 0,
    highlights = 0;
  for (let y = 3; y < GRID - 3; y++) {
    for (let x = 3; x < GRID - 3; x++) {
      const value = sampleAt(pixels, y * GRID + x);
      if (value < 30) shadows++;
      if (value > 240) highlights++;
    }
  }
  const warning = Math.max(shadows, highlights) > (GRID - 6) ** 2 * 0.65;
  let dim = 0,
    hot = 0,
    edges = 0,
    sum = 0,
    centre = 0,
    count = 0;
  for (let y = 4; y < 156; y += 2) {
    for (let x = 4; x < 156; x += 2) {
      const i = y * 160 + x,
        v = sampleAt(pixels, i);
      sum += v;
      dim += Number(v < 30);
      hot += Number(v > 240);
      // Prefer coherent edges over isolated noise. Cap strong boundaries.
      const edge = Math.max(
        Math.abs(sampleAt(pixels, i - 1) - sampleAt(pixels, i + 1)),
        Math.abs(sampleAt(pixels, i - 160) - sampleAt(pixels, i + 160))
      );
      edges += Math.min(36, Math.max(0, edge - 6));
      if ((x - 80) ** 2 + (y - 80) ** 2 < 196) {
        centre += v;
        count++;
      }
    }
  }
  const n = 76 * 76;
  const dark = centre / count < 26 || (sum / n < 70 && centre / count < 180);
  const problem = clipped || warning ? (dark ? 'dark' : 'glare') : null;
  const score =
    Math.min(10, edges / n) -
    (12 * (dim + hot)) / n -
    Math.max(0, 65 - sum / n) / 9 -
    Math.max(0, sum / n - 195) / 9;
  return { problem, dark, score };
}

export type FrameRating = ReturnType<typeof frameQuality> & {
  status: ReturnType<typeof orderedLighting>['status'] | null;
  crop?: WallCrop;
  usable: boolean;
};

export function assessFrame(
  pixels: Uint8Array,
  first?: Uint8Array
): FrameRating {
  const quality = frameQuality(pixels);
  if (quality.problem || !first)
    return { ...quality, status: null, usable: !quality.problem };
  if (first.every((v, i) => v === pixels[i]))
    return { ...quality, status: 'unchanged', usable: false };
  const { status, crop } = orderedLighting(first, pixels);
  const usable = ['changed', 'mixed', 'stable', 'uncertain'].includes(status);
  return { ...quality, status, usable, ...(crop ? { crop } : {}) };
}

// Eligibility before quality. No preference for any class or for a confident call.
export function selectFrame(ratings: FrameRating[]) {
  let index = -1;
  const outcomes = new Set<string>();
  let minX = GRID,
    maxX = 0;
  for (let i = 0; i < ratings.length; i++) {
    const r = ratings[i];
    if (!r || r.problem) continue;
    if (r.usable && r.status && r.status !== 'uncertain') {
      outcomes.add(r.status);
      const x = r.crop ? r.crop.left + r.crop.size / 2 : GRID / 2;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
    }
    const best = ratings[index];
    if (
      !best ||
      (r.usable && !best.usable) ||
      (r.usable === best.usable && r.score > best.score)
    )
      index = i;
  }
  // A burst that disagrees about a remaining mark cannot support a definite call.
  // Opposite sides of the wall can contain different marks.
  return { index, conflict: outcomes.size > 1 || maxX - minX > 28 };
}
