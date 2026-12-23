import type { LightFailure } from './lightFeatures';
import { edgeOffset } from './edgeOffset';
import { sharedOutline, pairedRims } from './faintOutline';
import { contrastOf, medianOf, sampleAt, WIDTH } from './lightingSupport';

// Coordinates are edges in the original 160 px preview, not photo pixels.
// Both exposures get exactly the same rectangle. Never search for a label.
export type WallCrop = { left: number; top: number; size: number };

function patchLevel(frame: Uint8Array, x: number, y: number) {
  const values: number[] = [];
  for (let j = -6; j < 6; j += 2)
    for (let i = -6; i < 6; i += 2)
      values.push(sampleAt(frame, (y + j) * WIDTH + x + i));
  return medianOf(values);
}

// Compare strips down the wall. A single dark spot outside the guide,
// a lone corner seam or a change in overall brightness cannot choose a crop.
function wallStrip(a: Uint8Array, b: Uint8Array, x: number) {
  return [80, 96, 112].map((y) => {
    const first = patchLevel(a, x, y),
      second = patchLevel(b, x, y);
    return { first, second, gain: contrastOf(second, first) };
  });
}

function cropForView(a: Uint8Array, b: Uint8Array, reason: LightFailure) {
  const centre = wallStrip(a, b, 80);
  const left = wallStrip(a, b, 48),
    right = wallStrip(a, b, 112);
  // A wide off-centre trough must lift along its whole length. Keep the
  // original guide inside the new frame and reject competing troughs.
  if (reason === 'align' || reason === 'centre') {
    const lifts = (side: typeof left, other: typeof left) =>
      side.every((point, i) => {
        const mid = sampleAt(centre, i),
          far = sampleAt(other, i);
        return (
          point.gain - mid.gain > 0.25 &&
          point.gain - far.gain > 0.25 &&
          contrastOf(mid.first, point.first) > 0.25 &&
          Math.abs(contrastOf(mid.second, point.second)) < 0.16
        );
      });
    if (lifts(left, right)) return { left: 0, top: 64, size: 96 };
    if (lifts(right, left)) return { left: 64, top: 64, size: 96 };
    if (reason === 'align') return null;
  }
  // Near the guide the same trough must extend into the lower wall.
  // Require lighter flanks in the darker photo and a directional change.
  const valley = centre.every((point, i) => {
    const l = sampleAt(left, i),
      r = sampleAt(right, i);
    return (
      contrastOf(Math.min(l.first, r.first), point.first) > 0.05 &&
      point.gain - (l.gain + r.gain) / 2 > 0.05
    );
  });
  if (!valley) return null;
  // With no dark centre in the full-frame comparison keep a narrower
  // field around the same column and include more of the lower wall.
  if (reason === 'centre') return { left: 24, top: 48, size: 112 };
  // If a bright window darkens as the target brightens, exclude that
  // edge. For weak changes keep the best-lit flank for the comparison.
  const omit = (side: typeof left, other: typeof left) =>
    side.filter((v, i) => {
      const far = sampleAt(other, i);
      return reason === 'unchanged'
        ? contrastOf(far.first, v.first) > 0.06 && v.gain - far.gain > 0.06
        : v.gain < -0.15 &&
            far.gain >= 0 &&
            contrastOf(v.first, sampleAt(centre, i).first) > 0.7;
    }).length >= 2;
  const x = omit(left, right) ? 40 : omit(right, left) ? 0 : 20;
  return { left: x, top: 40, size: 120 };
}

export function wallCrop(
  first: Uint8Array,
  second: Uint8Array,
  reason: LightFailure
) {
  if (reason === 'exposure') return null;
  const forward = cropForView(first, second, reason);
  const reverse = cropForView(second, first, reason);
  if (!!forward === !!reverse) return null;
  const crop = forward ?? reverse;
  if (!crop) return null;
  // A local match is insufficient. Fixed edges in the full wall must
  // also constrain both axes in both directions.
  const f = edgeOffset(first, second, 'faint'),
    r = edgeOffset(second, first, 'faint');
  if (!f || !r || Math.max(Math.abs(f.dx + r.dx), Math.abs(f.dy + r.dy)) > 1)
    return null;
  const dx = (f.dx - r.dx) / 2,
    dy = (f.dy - r.dy) / 2;
  if (reason === 'unchanged') {
    // A global exposure adjustment can brighten an entire wall. Only
    // reconsider a weak change if the original has two repeated rims.
    if (f.dx !== -r.dx || f.dy !== -r.dy) return null;
    const step = f.dy * WIDTH + f.dx;
    if (
      !sharedOutline(first, second, step) ||
      !pairedRims(first, second, step) ||
      !sharedOutline(second, first, -step) ||
      !pairedRims(second, first, -step)
    )
      return null;
  }
  return { crop, dx, dy };
}

// Bilinear sampling at pixel centres. There is no extrapolation beyond
// the preview, exposure adjustment or in-place change to the evidence.
export function cropPreview(frame: Uint8Array, crop: WallCrop) {
  const out = new Uint8Array(WIDTH * WIDTH);
  const axis = (p: number, origin: number) =>
    Math.max(
      0,
      Math.min(WIDTH - 1, origin + ((p + 0.5) * crop.size) / WIDTH - 0.5)
    );
  for (let y = 0; y < WIDTH; y++) {
    const sy = axis(y, crop.top),
      y0 = Math.floor(sy),
      y1 = Math.min(y0 + 1, WIDTH - 1),
      fy = sy - y0;
    for (let x = 0; x < WIDTH; x++) {
      const sx = axis(x, crop.left),
        x0 = Math.floor(sx),
        x1 = Math.min(x0 + 1, WIDTH - 1),
        fx = sx - x0;
      const line = (v: number) =>
        (1 - fx) * sampleAt(frame, v * WIDTH + x0) +
        fx * sampleAt(frame, v * WIDTH + x1);
      out[y * WIDTH + x] = Math.round((1 - fy) * line(y0) + fy * line(y1));
    }
  }
  return out;
}
