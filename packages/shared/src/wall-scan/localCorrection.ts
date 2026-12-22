import { cornerShadow } from './cornerShadow';
import {
  pairedRims,
  sharedArc,
  sharedOutline,
  smoothPaint,
} from './faintOutline';
import { sampleAt, contrastOf, medianOf, WIDTH } from './lightingSupport';

// Compare the registered guide to each neighbouring wall separately. A
// brighter window or a shadow moving on one side cannot supply both votes.
function wallContrasts(frame: Uint8Array, step: number) {
  const centre: number[] = [],
    left: number[] = [],
    right: number[] = [];
  for (let y = -12; y <= 12; y++) {
    const row = (80 + y) * WIDTH + 80 + step;
    for (let x = -45; x <= 45; x++) {
      if (x * x + y * y < 14 ** 2) centre.push(sampleAt(frame, row + x));
      else if (x < -30) left.push(sampleAt(frame, row + x));
      else if (x > 30) right.push(sampleAt(frame, row + x));
    }
  }
  const target = medianOf(centre);
  return [left, right].map((side) => contrastOf(medianOf(side), target));
}

// Only the shape check sees this copy. Keep the original luminance for
// exposure checks, registration, local contrast and the model score.
function localShape(frame: Uint8Array, step: number, faint: boolean) {
  const copy = new Uint8Array(frame);
  const vertical = (i: number) =>
    (sampleAt(frame, i - WIDTH) +
      2 * sampleAt(frame, i) +
      sampleAt(frame, i + WIDTH)) /
    4;
  for (let y = -48; y <= 48; y++) {
    const row = (80 + y) * WIDTH + 80 + step;
    if (!faint) {
      // Quantisation in dim paint can break an otherwise smooth shadow.
      for (let x = -50; x <= 50; x++) {
        const i = row + x;
        copy[i] = Math.round(
          (sampleAt(frame, i - 1) +
            2 * sampleAt(frame, i) +
            sampleAt(frame, i + 1)) /
            4
        );
      }
      continue;
    }

    // Suppress the horizontal illumination gradient with a running mean
    // one guide diameter wide. Give the remaining log contrast a modest
    // boost to preserve thin rims through byte rounding.
    const radius = 14;
    let sum = 0;
    for (let k = -radius; k <= radius; k++) sum += vertical(row - 48 + k);
    for (let x = -48; x <= 48; x++) {
      const i = row + x;
      const detail = contrastOf(vertical(i), sum / (2 * radius + 1));
      copy[i] = Math.min(255, Math.round(180 * Math.exp(1.25 * detail)));
      sum += vertical(i + radius + 1) - vertical(i - radius);
    }
  }
  return copy;
}

// Only called after the raw pair passes registration, exposure and change
// checks. Confirm the proposed outcome against both local wall faces.
export function localCorrection(
  a: Uint8Array,
  b: Uint8Array,
  step: number,
  kind: 'changed' | 'mixed'
) {
  const before = wallContrasts(a, 0);
  const after = wallContrasts(b, step);
  if (
    !before.every(
      (depth, side) => depth > 0.15 && depth - sampleAt(after, side) > 0.12
    )
  )
    return false;
  if (kind === 'changed') {
    if (
      sharedOutline(a, b, step) ||
      pairedRims(a, b, step) ||
      sharedArc(a, b, step) ||
      // Two separately traceable but displaced marks can also signal
      // parallax. A smoothing pass cannot resolve that disagreement.
      (sharedOutline(a, a, 0) && sharedOutline(b, b, 0))
    )
      return false;
    return cornerShadow(
      localShape(a, 0, false),
      localShape(b, step, false),
      step
    );
  }

  if (!smoothPaint(a, 0) || !smoothPaint(b, step)) return false;
  const first = localShape(a, 0, true),
    second = localShape(b, step, true);
  return (
    sharedOutline(first, second, step) && sharedOutline(second, first, -step)
  );
}
