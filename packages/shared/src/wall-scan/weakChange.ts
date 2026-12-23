import { regionalLight } from './directionalLight';
import { edgeOffset } from './edgeOffset';
import { registeredLevels } from './lightFeatures';
import { contrastOf, medianOf, WIDTH } from './lightingSupport';
import { texturedOffset } from './texturedOffset';

// Independent sensor noise in both shots can defeat an exact pixelwise
// tone-curve check. Average registered 7x7 blocks, then fit one exposure
// and gamma to the whole wall. Look for deviations across several blocks.
function spatialResidual(a: Uint8Array, b: Uint8Array, step: number) {
  const first: number[] = [];
  const second: number[] = [];
  let sx = 0,
    sy = 0,
    xx = 0,
    xy = 0;
  for (let y = 10; y < 150; y += 7)
    for (let x = 10; x < 150; x += 7) {
      let p = 0,
        q = 0;
      for (let v = y; v < y + 7; v++)
        for (let i = v * WIDTH + x; i < v * WIDTH + x + 7; i++) {
          p += a[i] ?? 0;
          q += b[i + step] ?? 0;
        }
      if (Math.min(p, q) < 12 * 49 || Math.max(p, q) > 244 * 49) continue;
      const u = Math.log(p / 49),
        w = Math.log(q / 49);
      first.push(u);
      second.push(w);
      sx += u;
      sy += w;
      xx += u * u;
      xy += u * w;
    }
  const n = first.length;
  if (n < 200) return false;
  const slope = (xy - (sx * sy) / n) / Math.max(1e-6, xx - (sx * sx) / n);
  const gamma = Math.max(0.5, Math.min(2, slope));
  const gain = medianOf(second.map((w, i) => w - gamma * (first[i] ?? 0)));
  let changed = 0;
  for (let i = 0; i < n; i++) {
    const prediction = Math.exp(gain + gamma * (first[i] ?? 0));
    if (Math.abs(prediction - Math.exp(second[i] ?? 0)) > 5) changed++;
  }
  return changed >= 4;
}

// A lamp can light only part of the background. Check the guide against
// that wall using both a median and a mean, and a smaller central disk.
// Evaluate around each photo's centre to catch off-centre marks.
function weakReading(a: Uint8Array, b: Uint8Array, dx: number, dy: number) {
  const raw = registeredLevels(a, b, dx, dy, undefined, true);
  if (
    !raw.result ||
    raw.scatter > 0.1 ||
    raw.noise > 0.05 ||
    Math.abs(raw.result.relief) > 0.11
  )
    return null;
  const { initial, innerA, innerB, outsideA, outsideB, result } = raw;
  const mean = (v: number[]) => v.reduce((s, t) => s + t, 0) / v.length;
  const readings = (depth: number, wall: number[], centre: number[]) => [
    depth,
    contrastOf(medianOf(wall), medianOf(centre)),
    contrastOf(mean(wall), mean(centre)),
  ];
  const first = readings(initial, outsideA, innerA);
  const second = readings(result.remaining, outsideB, innerB);
  const strong = (v: number[]) => v.every((n) => n > 0.15);
  const cleared = (v: number[]) => v.every((n) => n < 0);
  if ((strong(first) && cleared(second)) || (strong(second) && cleared(first)))
    return { a, b, sample: result, status: 'changed' as const };
  // An isolated bright strip can move the median. Require most of the
  // contrast to remain at both radii, with a tighter limit on the mean.
  if (
    Math.min(initial, result.remaining) > 0.1 &&
    first.every((p, i) => {
      const q = second[i] ?? 0;
      return (
        Math.min(p, q) >
          Math.max(0.05, Math.max(p, q) * (i === 1 ? 0.4 : 0.5)) &&
        Math.abs(p - q) < (i === 2 ? 0.1 : 0.2)
      );
    })
  )
    return { a, b, sample: result, status: 'stable' as const };
  return null;
}

// If grain is too sparse, require the same strong edge to register in
// both searches, with independent reverse support to within one pixel.
function weakEdge(a: Uint8Array, b: Uint8Array) {
  const strong = edgeOffset(a, b);
  if (!strong) return null;
  const fine = edgeOffset(a, b, 'faint'),
    back = edgeOffset(b, a, 'faint');
  return fine &&
    back &&
    strong.dx === fine.dx &&
    strong.dy === fine.dy &&
    Math.abs(strong.dx + back.dx) + Math.abs(strong.dy + back.dy) <= 1
    ? strong
    : null;
}

export function weakChange(a: Uint8Array, b: Uint8Array) {
  let match = texturedOffset(a, b);
  const edgesOnly = !match;
  if (!match) {
    const f = weakEdge(a, b),
      r = weakEdge(b, a);
    if (f && r && (f.dx !== -r.dx || f.dy !== -r.dy)) return null;
    match = f ?? (r && { dx: -r.dx, dy: -r.dy });
  }
  if (!match) return null;
  const { dx, dy } = match;
  const f = weakReading(a, b, dx, dy);
  if (!f || (edgesOnly && f.status !== 'stable')) return null;
  const r = weakReading(b, a, -dx, -dy);
  const step = dy * WIDTH + dx;
  if (
    !r ||
    f.status !== r.status ||
    !regionalLight(a, b, step) ||
    !spatialResidual(a, b, step) ||
    !spatialResidual(b, a, -step)
  )
    return null;
  return f.sample.remaining < r.sample.remaining ? f : r;
}
