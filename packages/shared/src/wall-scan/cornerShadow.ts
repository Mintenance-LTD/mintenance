import { sharedArc, sharedOutline } from './faintOutline';
import { sampleAt, contrastOf, medianOf, WIDTH } from './lightingSupport';

// Sample a narrow horizontal strip through the guide. Medians suppress
// pixel grain while retaining hard steps at window frames or fittings.
function shadowStrip(frame: Uint8Array, centre: number) {
  const strip: number[] = [];
  for (let x = -48; x <= 48; x += 4) {
    const samples: number[] = [];
    for (let dy = -2; dy <= 2; dy++) {
      const i = centre + x + WIDTH * dy;
      samples.push(
        sampleAt(frame, i - 1),
        sampleAt(frame, i),
        sampleAt(frame, i + 1)
      );
    }
    const level = medianOf(samples);
    if (level < 18 || level > 240) return null;
    strip.push(level);
  }

  // Look for gradual brightening away from a corner. Skip the central
  // seam, which can change polarity when the light source moves.
  let dip = 0,
    bend = 0,
    energy = 0;
  for (const side of [-1, 1]) {
    let last = 0;
    for (let k = 2; k <= 12; k++) {
      const i = 12 + side * k;
      const slope = contrastOf(sampleAt(strip, i), sampleAt(strip, i - side));
      dip = Math.max(dip, -slope);
      if (k > 2) {
        const change = Math.abs(slope - last);
        bend = Math.max(bend, change);
        energy += change * change;
      }
      last = slope;
    }
  }
  const outer = (i: number) =>
    (sampleAt(strip, i) +
      sampleAt(strip, i + 1) +
      sampleAt(strip, i + 2) +
      sampleAt(strip, i + 3)) /
    4;
  const left = outer(0),
    right = outer(21);
  const target =
    (sampleAt(strip, 11) + sampleAt(strip, 12) + sampleAt(strip, 13)) / 3;
  return {
    depth: contrastOf((left + right) / 2, target),
    weaker: contrastOf(Math.min(left, right), target),
    imbalance: contrastOf(left, right),
    dip,
    bend,
    roughness: Math.sqrt(energy / 20),
  };
}

// Called only after registration and exposure checks. A general increase
// in exposure cannot explain both fading corner contrast and a large
// reduction in the light difference between the two sides of a wall.
export function cornerShadow(a: Uint8Array, b: Uint8Array, step: number) {
  let left = 0,
    right = 0;
  for (let y = -16; y <= 16; y += 8) {
    const i = (80 + y) * WIDTH + 80;
    const before = shadowStrip(a, i),
      after = shadowStrip(b, i + step);
    if (!before || !after) continue;
    // A hard boundary, a second trough, or fine residual structure in
    // the brighter view prevents a clearing vote on this strip.
    if (
      before.dip >= 0.04 ||
      before.bend >= 0.2 ||
      after.dip >= 0.03 ||
      after.bend >= 0.05 ||
      after.roughness >= 0.02 ||
      after.weaker <= 0.02
    )
      continue;
    const drop = before.depth - after.depth;
    const imbalance = Math.abs(before.imbalance);
    if (
      before.depth <= 0.14 ||
      drop <= Math.max(0.08, 0.3 * before.depth) ||
      imbalance - Math.abs(after.imbalance) <= Math.max(0.08, imbalance / 2)
    )
      continue;
    if (before.imbalance > 0) left++;
    else right++;
  }
  // Allow one obstructed strip. A traceable boundary in both frames
  // takes precedence, even when a shadow lifts over it.
  return (
    Math.max(left, right) >= 4 &&
    !sharedOutline(a, b, step) &&
    !sharedArc(a, b, step)
  );
}
