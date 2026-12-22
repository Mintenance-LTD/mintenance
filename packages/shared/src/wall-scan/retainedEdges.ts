import { sampleAt, contrastOf, medianOf, WIDTH } from './lightingSupport';

// A doorway can make the distant background unreliable. Compare strips of
// wall at the same height as the mark, separately on either side of it.
// Keep these strips inside the outer alignment region.
function sideContrast(
  frame: Uint8Array,
  step: number,
  side: number,
  y: number
) {
  const inner: number[] = [],
    outer: number[] = [];
  for (let v = y; v < y + 8; v += 2)
    for (let x = 2; x <= 10; x += 2) {
      const i = (80 + v) * WIDTH + 80 + step + side * x;
      inner.push(sampleAt(frame, i));
      outer.push(sampleAt(frame, i + 24 * side));
    }
  return contrastOf(medianOf(outer), medianOf(inner));
}

function rise(frame: Uint8Array, i: number, side: number) {
  const stripe = (j: number) =>
    (sampleAt(frame, j - WIDTH) +
      sampleAt(frame, j) +
      sampleAt(frame, j + WIDTH)) /
    3;
  const inside = stripe(i - 2 * side),
    outside = stripe(i + 2 * side);
  if (inside < 40 || outside > 235) return 0;
  const near = contrastOf(outside, inside);
  if (near <= 0.03 || near > 0.35) return 0;
  // Remove the slope of the local illumination.
  return Math.min(
    near,
    near - contrastOf(stripe(i + 6 * side), stripe(i - 6 * side)) / 3
  );
}

// Look for a connected transition on both frames. A single straight
// corner, a few isolated bricks or a smooth trough cannot supply both
// moving boundaries of the mark.
function flankDrift(a: Uint8Array, b: Uint8Array, step: number, side: number) {
  const upper: number[] = [],
    lower: number[] = [];
  let lastRow = -32,
    lastX = 0,
    connected = 0;
  for (let y = -28; y <= 28; y++) {
    let best = 0.03,
      position = 0;
    for (let x = 4; x <= 30; x++) {
      const i = (80 + y) * WIDTH + 80 + side * x,
        j = i + step;
      const first = rise(a, i, side);
      if (first <= best) continue;
      const second = Math.max(
        rise(b, j - 1, side),
        rise(b, j, side),
        rise(b, j + 1, side)
      );
      const strength = Math.min(first, second);
      if (strength > best) {
        best = strength;
        position = x;
      }
    }
    if (!position) continue;
    if (y - lastRow <= 2 && Math.abs(lastX - position) <= 3) connected++;
    lastRow = y;
    lastX = position;
    if (y <= -4) upper.push(position);
    if (y >= 4) lower.push(position);
  }
  if (connected < 36 || Math.min(upper.length, lower.length) < 10) return 0;
  // The corner seam can be the strongest edge in several rows. Use
  // the upper quartile to follow the wider rim without trusting outliers.
  const outer = (widths: number[]) =>
    sampleAt(
      widths.sort((a, b) => a - b),
      Math.floor(widths.length * 0.75)
    );
  return outer(lower) - outer(upper);
}

export function retainedEdges(a: Uint8Array, b: Uint8Array, step: number) {
  const changes: number[] = [];
  for (const side of [-1, 1]) {
    const drops: number[] = [];
    for (let y = -20; y < 20; y += 8) {
      const before = sideContrast(a, 0, side, y);
      const after = sideContrast(b, step, side, y);
      if (before > 0.08 && after > 0.055) drops.push(before - after);
    }
    if (drops.length < 4) return false;
    changes.push(medianOf(drops));
  }
  if ((sampleAt(changes, 0) + sampleAt(changes, 1)) / 2 <= 0.08) return false;
  const left = flankDrift(a, b, step, -1),
    right = flankDrift(a, b, step, 1);
  return Math.min(Math.abs(left), Math.abs(right)) >= 4 && left * right > 0;
}
