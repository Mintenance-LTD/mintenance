import { sampleAt } from './lightingSupport';
// Small perspective changes can displace a window more than the masonry
// around the guide. Register the nearer courses and verify the same shift
// on detail beyond those courses. Leave all lighting measurements untouched.
const masonryWidth = 160;

function jointDetail(frame: Uint8Array) {
  const smooth = new Float32Array(frame.length);
  const detail = new Float32Array(frame.length);
  const w = masonryWidth;
  for (let i = w + 1; i < frame.length - w - 1; i++) {
    let sum = 0;
    for (let j = i - w; j <= i + w; j += w)
      sum +=
        sampleAt(frame, j - 1) + sampleAt(frame, j) + sampleAt(frame, j + 1);
    smooth[i] = sum / 9;
  }
  // A five-point Laplacian removes gentle lighting ramps. Cap hard trim.
  const d = 4 * w;
  for (let i = d + w; i < frame.length - d - w; i++) {
    const v =
      2 * sampleAt(smooth, i) -
      (sampleAt(smooth, i - 4) +
        sampleAt(smooth, i + 4) +
        sampleAt(smooth, i - d) +
        sampleAt(smooth, i + d)) /
        2;
    detail[i] = Math.max(-16, Math.min(16, v));
  }
  return detail;
}

function masonryBand(low: number, high: number, stride = 2) {
  const points = Array.from({ length: 4 }, () => [] as number[]);
  for (let y = -high; y <= high; y += stride)
    for (let x = -high; x <= high; x += stride) {
      const r = x * x + y * y;
      if (r < low * low || r > high * high) continue;
      sampleAt(points, Number(x >= 0) + 2 * Number(y >= 0)).push(
        (y + 80) * masonryWidth + 80 + x
      );
    }
  return points;
}

// The widest derivative reaches five pixels. Starting at 35 keeps the
// complete central measurement (radius below 30) out of the shift search.
const courses = masonryBand(35, 50);
const courseSites = courses.flat();
// The outer band reaches pixel 144. Leave five pixels for jointDetail's
// smoothing and derivative, and the same ten-pixel border as measureLighting.
const outerRadius = 64;
const maxCourseShift = masonryWidth - 1 - (80 + outerRadius) - 5;
const outerCourses = masonryBand(50, outerRadius);
// At low exposure a thin joint can fall between every other sample.
// Count all pixels for the texture check. Keep the coarser search grid.
const densityBands = [
  ...masonryBand(35, 50, 1),
  ...masonryBand(50, outerRadius, 1),
];
const innerCourses = masonryBand(0, 34).flat();

export function detailScore(
  a: Float32Array,
  b: Float32Array,
  sites: number[],
  step: number,
  minPower = 9
) {
  let aa = 0,
    bb = 0,
    ab = 0;
  for (let k = 0; k < sites.length; k++) {
    const i = sites[k];
    if (i === undefined) throw new RangeError('Missing detail site');
    const u = a[i],
      v = b[i + step];
    if (u === undefined || v === undefined)
      throw new RangeError('Invalid detail sample index');
    aa += u * u;
    bb += v * v;
    ab += u * v;
  }
  return Math.min(aa, bb) < sites.length * minPower
    ? 0
    : ab / Math.sqrt(aa * bb);
}

function courseMatch(
  a: Float32Array,
  b: Float32Array,
  sites: number[],
  step: number
) {
  return Math.min(
    detailScore(a, b, sites, step),
    detailScore(b, a, sites, -step)
  );
}

export function masonryOffset(first: Uint8Array, second: Uint8Array) {
  const a = jointDetail(first),
    b = jointDetail(second);
  // Restrict this fallback to textured walls. A lone seam or skirting
  // line on smooth paint can match unrelated corners surprisingly well.
  for (const field of [a, b]) {
    for (const sites of densityBands) {
      let detail = 0;
      for (const i of sites) if (Math.abs(sampleAt(field, i)) >= 3) detail++;
      if (detail * 5 < sites.length) return null;
    }
  }
  // A repeating grid cannot establish which joint moved. Search beyond
  // the accepted range, and check longer axial periods separately.
  let repeated = 0;
  for (let shift = 6; shift <= 24; shift++) {
    for (const d of [1, masonryWidth]) {
      const firstPeak = detailScore(a, a, courseSites, shift * d),
        secondPeak = detailScore(b, b, courseSites, shift * d);
      if (Math.max(firstPeak, secondPeak) > 0.8) return null;
      repeated = Math.max(repeated, Math.min(firstPeak, secondPeak));
    }
  }
  const peaks = [];
  for (let dy = -12; dy <= 12; dy++)
    for (let dx = -12; dx <= 12; dx++) {
      const score = courseMatch(a, b, courseSites, dy * masonryWidth + dx);
      peaks.push({ dx, dy, score });
    }
  peaks.sort((a, b) => b.score - a.score);
  const { dx, dy, score } = sampleAt(peaks, 0);
  if (
    score < 0.25 ||
    score < 1.75 * repeated ||
    Math.max(Math.abs(dx), Math.abs(dy)) > maxCourseShift
  )
    return null;
  const step = dy * masonryWidth + dx;
  // A high-contrast joint in one quadrant can give a nearby false peak.
  // Resolve a close rival only if the best translation also wins by
  // the same margin on independent detail in a second quadrant.
  const secondRegion = (d: number) =>
    sampleAt(
      courses.map((s) => courseMatch(a, b, s, d)).sort((p, q) => q - p),
      1
    );
  const support = secondRegion(step);
  for (const p of peaks) {
    if (score - p.score >= 0.05) break;
    if (Math.max(Math.abs(dx - p.dx), Math.abs(dy - p.dy)) <= 2) continue;
    if (support - secondRegion(p.dy * masonryWidth + p.dx) < 0.05) return null;
  }
  if (
    support <= 0.3 ||
    !outerCourses.some((s) => courseMatch(a, b, s, step) > 0.2) ||
    courseMatch(a, b, innerCourses, step) < 0.2
  )
    return null;
  return { dx, dy };
}
