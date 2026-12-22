// Sampling windows have fixed bounds. An invalid index is a programming
// error and must never silently contribute a dark pixel or a missing vote.
export function sampleAt<T>(values: ArrayLike<T>, index: number): T {
  const value = values[index];
  if (value === undefined)
    throw new RangeError('Invalid wall scan sample index');
  return value;
}

// Both fallbacks work on the original, registered 160 px previews.
// Never change exposure or select a better looking patch in the second view.
export const WIDTH = 160;
export const medianOf = (values: number[]) =>
  sampleAt(
    values.sort((a, b) => a - b),
    Math.floor(values.length / 2)
  );
export const contrastOf = (reference: number, target: number) =>
  Math.log((reference + 4) / (target + 4));

// An 8 px disk shifted by at most 6 px fits entirely in the 14 px guide.
// Reject a lone edge or a slope by looking for brighter wall on opposite sides.
export function focusInGuide(a: Uint8Array, background: number) {
  let best:
    { x: number; y: number; level: number; distance: number } | undefined;
  for (let y = -6; y <= 6; y += 2)
    for (let x = -6; x <= 6; x += 2) {
      const distance = x * x + y * y;
      if (distance > 36) continue;
      const samples: number[] = [];
      for (let v = -6; v <= 6; v += 2)
        for (let u = -6; u <= 6; u += 2) {
          if (u * u + v * v >= 64) continue;
          samples.push(sampleAt(a, (80 + y + v) * WIDTH + 80 + x + u));
        }
      const level = medianOf(samples);
      // At least two thirds of the disk must be visibly darker than the wall.
      if (
        contrastOf(background, level) < 0.1 ||
        contrastOf(
          background,
          sampleAt(samples, Math.floor((2 * samples.length) / 3))
        ) < 0.07
      )
        continue;
      if (
        !best ||
        level < best.level ||
        (level === best.level && distance < best.distance)
      )
        best = { x, y, level, distance };
    }
  if (!best) return null;
  const sides: number[][] = [[], [], [], []];
  for (let v = -28; v <= 28; v += 2)
    for (let u = -28; u <= 28; u += 2) {
      const r = u * u + v * v;
      if (r < 14 * 14 || r >= 30 * 30 || Math.abs(u) === Math.abs(v)) continue;
      const sector =
        Math.abs(u) > Math.abs(v) ? Number(u > 0) : 2 + Number(v > 0);
      sampleAt(sides, sector).push(
        sampleAt(a, (80 + best.y + v) * WIDTH + 80 + best.x + u)
      );
    }
  const { level, x, y } = best;
  const light = sides.map(
    (values) => contrastOf(medianOf(values), level) > 0.05
  );
  return (light[0] && light[1]) || (light[2] && light[3]) ? { x, y } : null;
}

// Assess whether uneven light across the background still permits a local
// comparison. The annulus between the target ring and the far reference has
// not contributed to the classifier. Use it only to check the wider reading.
export function localLightCheck(
  a: Uint8Array,
  b: Uint8Array,
  step: number,
  targetA: number,
  targetB: number,
  coreGain: number,
  registeredClearance?: number
) {
  const nearA: number[] = [],
    nearB: number[] = [],
    nearGain: number[] = [];
  const sectors = Array.from({ length: 8 }, () => ({
    near: [] as number[],
    far: [] as number[],
  }));
  for (let y = -70; y < 70; y += 2)
    for (let x = -70; x < 70; x += 2) {
      const radius = x * x + y * y;
      if (radius < 30 * 30) continue;
      const i = (80 + y) * WIDTH + 80 + x;
      const u = sampleAt(a, i),
        v = sampleAt(b, i + step);
      const change = contrastOf(v, u);
      const index = Math.round((Math.atan2(y, x) * 4) / Math.PI) + 4;
      const sector = sampleAt(sectors, index % 8);
      if (radius > 50 * 50) sector.far.push(change);
      else {
        sector.near.push(change);
        nearA.push(u);
        nearB.push(v);
        nearGain.push(change);
      }
    }
  // A window or door can disturb one side. Require consistent changes along
  // most directions and reject irregular light bands or reflections.
  let supported = 0;
  for (const { near, far } of sectors) {
    const u = medianOf(near),
      v = medianOf(far);
    if (
      Math.abs(u - v) <= 0.3 &&
      medianOf(near.map((d) => Math.abs(d - u))) < 0.15 &&
      medianOf(far.map((d) => Math.abs(d - v))) < 0.15
    )
      supported++;
  }
  const before = contrastOf(medianOf(nearA), targetA);
  const after = contrastOf(medianOf(nearB), targetB);
  const relief = coreGain - medianOf(nearGain);
  // If texture independently confirms registration and the patch has
  // brightened strongly, check for a faint remnant. With inconsistent
  // lighting, only accept a target brighter than BOTH backgrounds, with
  // comparable readings from the two regions.
  if (registeredClearance !== undefined) {
    if (relief <= 0.06 || after >= 0.1) return null;
    if (
      supported < 6 &&
      (Math.max(after, registeredClearance) >= 0 ||
        Math.abs(after - registeredClearance) >= 0.18)
    )
      return null;
  } else if (supported < 6) return null;
  return { before, after, relief };
}
