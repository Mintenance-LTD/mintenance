import { registeredLevels, type LightSample } from './lightFeatures';
import { contrastOf, medianOf, sampleAt, WIDTH } from './lightingSupport';
import { backgroundChange } from './texturedLighting';

// A small lit region can have little influence on the guide median.
// Require both an independently brighter inner area and a dark footprint
// that remains at the same positions, concentrated inside the guide.
export function partialLift(a: Uint8Array, b: Uint8Array, sample: LightSample) {
  if ('reason' in sample) return null;
  const { dx, dy } = sample;
  if (Math.max(Math.abs(dx), Math.abs(dy)) > 6) return null;
  const direct = registeredLevels(a, b, dx, dy);
  const inverse = registeredLevels(b, a, -dx, -dy);
  if (!direct.result || !inverse.result) return null;
  if (
    Math.min(direct.noise, inverse.noise) < 0.05 ||
    Math.max(direct.noise, inverse.noise, direct.scatter, inverse.scatter) >
      0.25 ||
    Math.min(
      direct.initial,
      direct.result.remaining,
      inverse.initial,
      inverse.result.remaining
    ) < 0.14
  )
    return null;
  const forward = direct.result.relief > 0.06 && inverse.result.relief < -0.06;
  const reverse = direct.result.relief < -0.06 && inverse.result.relief > 0.06;
  if (!forward && !reverse) return null;
  const raw = forward ? direct : inverse;
  if (!raw.result) return null;
  if (reverse) [a, b] = [b, a];
  const { result } = raw;
  const step = result.dy * WIDTH + result.dx;
  if (!backgroundChange(a, b, step) || !backgroundChange(b, a, -step))
    return null;
  const p = medianOf(raw.outsideA);
  const q = medianOf(raw.outsideB);
  const region = (low: number, high: number) => {
    const u: number[] = [],
      v: number[] = [],
      g: number[] = [];
    let dark = 0,
      lift = 0,
      opposing = 0;
    for (let y = 1 - high; y < high; y++)
      for (let x = 1 - high; x < high; x++) {
        const radius = x * x + y * y;
        if (radius >= high * high || radius < low * low) continue;
        const i = WIDTH * (80 + y) + 80 + x;
        const first = sampleAt(a, i),
          last = sampleAt(b, i + step);
        if (Math.min(first, last) < 12 || Math.max(first, last) > 244) continue;
        const gain = contrastOf(last, first) - result.gain;
        u.push(first);
        v.push(last);
        g.push(gain);
        if (Math.min(contrastOf(p, first), contrastOf(q, last)) > 0.14) dark++;
        if (gain > 0.35 && last - first > 35) lift++;
        if (gain < -0.18) opposing++;
      }
    const n = u.length;
    if (n < 0.85 * Math.PI * (high * high - low * low)) return null;
    const before = contrastOf(p, medianOf(u)),
      after = contrastOf(q, medianOf(v));
    return {
      gain: medianOf(g),
      before,
      after,
      dark: dark / n,
      lift: lift / n,
      opposing: opposing / n,
    };
  };
  const inner = region(0, 9),
    full = region(0, 14),
    rim = region(14, 30);
  if (!inner || !full || !rim) return null;
  if (
    Math.min(inner.gain, inner.before - inner.after) < 0.075 ||
    Math.min(inner.after, full.after) < 0.14 ||
    Math.max(rim.before, rim.after) > 0.1 ||
    Math.min(inner.lift, full.lift) < 0.03 ||
    inner.opposing > 0.05 ||
    full.opposing > 0.1 ||
    inner.dark < 0.5 ||
    full.dark < 0.4 ||
    inner.dark < 2 * rim.dark
  )
    return null;
  return { a, b, sample: result, status: 'mixed' as const };
}
