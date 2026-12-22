import { registeredLevels } from './lightFeatures';
import { WIDTH, medianOf } from './lightingSupport';

// With opposing lamps the guide can be brighter than the distant wall
// in both views. Predict its local level from paint outside the guide.
// Opposite sectors remove the linear slope. The remaining quadratic
// term is proportional to squared radius along each diameter.
function localDepth(frame: Uint8Array, step: number) {
  const bands = Array.from({ length: 4 }, () =>
    Array.from({ length: 12 }, () => ({ sum: 0, n: 0 }))
  );
  for (let y = -37; y <= 37; y++)
    for (let x = -37; x <= 37; x++) {
      const r = x * x + y * y;
      if (
        r === 0 ||
        r >= 38 ** 2 ||
        (r >= 14 ** 2 && r < 24 ** 2) ||
        (r >= 30 ** 2 && r < 32 ** 2)
      )
        continue;
      const band = r < 8 ** 2 ? 0 : r < 14 ** 2 ? 1 : r < 30 ** 2 ? 2 : 3;
      const index = (Math.round((6 * Math.atan2(y, x)) / Math.PI) + 12) % 12;
      const s = bands[band]?.[index];
      const pixel = frame[WIDTH * (80 + y) + 80 + x + step] ?? 0;
      if (!s || pixel < 16 || pixel > 240) continue;
      s.sum += Math.log(pixel + 4);
      s.n++;
    }
  const depths: number[][] = [[], []];
  for (let k = 0; k < 6; k++) {
    const means = bands.map((sectors, j) => {
      const a = sectors[k],
        b = sectors[k + 6];
      if (!a || !b || Math.min(a.n, b.n) < (j < 2 ? 10 : 60)) return NaN;
      return (a.sum / a.n + b.sum / b.n) / 2;
    });
    const [core, rim, near, far] = means;
    if (
      core === undefined ||
      rim === undefined ||
      near === undefined ||
      far === undefined ||
      !means.every(Number.isFinite)
    )
      return null;
    // Mean squared radii of the four annuli are 32, 130, 738 and 1234.
    const curvature = (far - near) / (1234 - 738);
    depths[0]?.push(near - core - curvature * (738 - 32));
    depths[1]?.push(near - rim - curvature * (738 - 130));
  }
  const mean = depths.map((v) => v.reduce((a, b) => a + b, 0) / v.length);
  let spread = 0;
  for (let j = 0; j < 2; j++) {
    const depth = mean[j] ?? 0;
    const variance =
      depths[j]?.reduce((s, v) => s + (v - depth) ** 2, 0) ?? Infinity;
    spread = Math.max(spread, Math.sqrt(variance / 6));
  }
  const lo = Math.min(...mean),
    hi = Math.max(...mean);
  if (hi - lo > 0.035 || spread > 0.05) return null;
  return { lo, hi, spread, depths: depths.flat() };
}

function faintResponse(a: Uint8Array, b: Uint8Array, step: number) {
  const first = localDepth(a, 0);
  if (!first || first.lo < 0.04) return null;
  const second = localDepth(b, step);
  if (!second) return null;
  const smooth = Math.max(first.spread, second.spread) < 0.035;
  if (
    smooth &&
    Math.min(first.lo, second.lo) > 0.055 &&
    Math.max(first.hi - second.lo, second.hi - first.lo) < 0.04
  )
    return 'stable' as const;
  if (second.hi >= 0.025 || second.lo <= -0.03) return null;
  // If grain is stronger than the individual depth estimate, cancel it
  // using the same wall locations. Both zones must clear on every axis.
  const paired = first.depths.every(
    (v, i) => v - (second.depths[i] ?? Infinity) > 0.05
  );
  if (paired || (smooth && first.lo > 0.055 && first.lo - second.hi > 0.05))
    return 'changed' as const;
  return null;
}

// Strongly directional lighting can make a smooth, bare centre look
// darker than the frame. Withhold a persistent label only when the same
// smooth field fully explains the centre and the rim in both images.
export function smoothFalloff(a: Uint8Array, b: Uint8Array, step: number) {
  const first = localDepth(a, 0),
    second = localDepth(b, step);
  return (
    !!first &&
    !!second &&
    Math.max(first.spread, second.spread) < 0.035 &&
    Math.max(first.hi, second.hi) < 0.035 &&
    Math.min(first.lo, second.lo) > -0.035
  );
}

// Resolve heterogeneous surfaces by comparing distributions rather than
// letting a single median decide which side of a moving shadow to follow.
// The small spatial averages reject grain. Keep paired log gains as an
// independent check since matching quantiles need not be the same pixels.
function lightDistributions(a: Uint8Array, b: Uint8Array, step: number) {
  const groups = Array.from({ length: 4 }, () => ({
    first: [] as number[],
    second: [] as number[],
    gains: [] as number[],
    count: 0,
  }));
  for (let y = -68; y <= 68; y += 4)
    for (let x = -68; x <= 68; x += 4) {
      const r = x * x + y * y;
      if (r >= 14 ** 2 && r < 32 ** 2) continue;
      const g = groups[r < 10 ** 2 ? 0 : r < 14 ** 2 ? 1 : r < 50 ** 2 ? 2 : 3];
      if (!g) continue;
      g.count++;
      let p = 0,
        q = 0;
      for (let v = -1; v <= 1; v++)
        for (let u = -1; u <= 1; u++) {
          const i = WIDTH * (80 + y + v) + 80 + x + u;
          p += a[i] ?? 0;
          q += b[i + step] ?? 0;
        }
      if (Math.min(p, q) < 12 * 9 || Math.max(p, q) > 244 * 9) continue;
      const first = Math.log(p / 9 + 4),
        second = Math.log(q / 9 + 4);
      g.first.push(first);
      g.second.push(second);
      g.gains.push(second - first);
    }
  if (groups.some((g) => g.gains.length < 0.7 * g.count)) return null;
  function quartiles(values: number[]) {
    values.sort((a, b) => a - b);
    return [0.25, 0.5, 0.75].map(
      (p) => values[Math.floor(p * values.length)] ?? NaN
    );
  }
  return groups.map((g) => ({
    first: quartiles(g.first),
    second: quartiles(g.second),
    gain: medianOf(g.gains),
    low: g.gains[Math.floor(g.gains.length / 4)] ?? NaN,
    high: g.gains[Math.floor(g.gains.length * 0.75)] ?? NaN,
  }));
}

export function lowContrastReading(
  a: Uint8Array,
  b: Uint8Array,
  dx: number,
  dy: number
) {
  const raw = registeredLevels(a, b, dx, dy, undefined, true);
  if (!raw.result) return null;
  const { initial, result, noise } = raw;
  const { remaining, relief } = result;
  const step = dy * WIDTH + dx;
  const faint = faintResponse(a, b, step);
  if (faint) return { a, b, sample: result, status: faint };
  if (initial < 0.14 || noise > 0.36) return null;
  const distribution = lightDistributions(a, b, step);
  if (!distribution) return null;
  const [core, rim, near, far] = distribution;
  if (!core || !rim || !near || !far) return null;
  // A dark band between bright regions breaks the smooth-light assumption.
  if (Math.abs(far.gain - near.gain) > 0.3) return null;
  const compare = (wall: typeof far) => {
    const before = wall.first.map((x, i) => x - (core.first[i] ?? NaN));
    const after = wall.second.map((x, i) => x - (core.second[i] ?? NaN));
    const drops = before.map((x, i) => x - (after[i] ?? NaN));
    return { before, after, drops };
  };
  const local = compare(near),
    wide = compare(far);
  const drop = initial - remaining;
  const centre = core.gain - far.gain,
    border = rim.gain - far.gain;
  const before = wide.before[1] ?? NaN,
    after = wide.after[1] ?? NaN,
    nearAfter = local.after[1] ?? NaN;
  const middle = (values: number[]) => medianOf([...values]);
  if (
    Math.min(initial, remaining) > 0.16 &&
    Math.abs(drop) < 0.12 &&
    noise < 0.32 &&
    Math.min(before, after) > 0.14 &&
    Math.min(middle(wide.before), middle(wide.after)) > 0.13 &&
    Math.min(middle(local.before), middle(local.after)) > 0.03 &&
    Math.max(Math.abs(centre), Math.abs(border)) < 0.23 &&
    Math.abs(centre - border) < 0.16 &&
    Math.abs(wide.drops[2] ?? Infinity) < 0.16 &&
    middle(wide.drops.map(Math.abs)) < 0.1 &&
    middle(local.drops.map(Math.abs)) < 0.1
  )
    return { a, b, sample: result, status: 'stable' as const };
  // Require the rim to brighten too. When the nearer wall is inside the
  // same broad shadow it may offer little contrast even before the lift.
  const wideChange = middle(wide.drops),
    nearChange = middle(local.drops);
  // A shadow can lift on only part of a darker surface. Check separately
  // that the lower quarter follows the wall and the upper quarter lifts
  // in BOTH the centre and rim. The median mark must still be present.
  if (
    drop > 0.24 &&
    relief > 0.14 &&
    noise < 0.3 &&
    Math.min(remaining, after, nearAfter) > 0.12 &&
    Math.min(wideChange, nearChange) > 0.15 &&
    Math.min(core.high, rim.high) - far.gain > 0.35 &&
    Math.max(Math.abs(core.low - far.gain), Math.abs(rim.low - far.gain)) < 0.16
  )
    return { a, b, sample: result, status: 'mixed' as const };
  const lift = Math.min(centre, border);
  if (lift <= 0.025 || Math.abs(centre - border) >= 0.25 || relief <= 0.03)
    return null;
  if (drop < 0.18 && Math.min(remaining, after, nearAfter) > 0.04) return null;
  if (
    (drop > 0.13 || (lift > 0.14 && remaining < 0.1)) &&
    wideChange > 0.09 &&
    (nearChange > 0.06 ||
      (Math.max(after, nearAfter) < 0.03 && wideChange > 0.1)) &&
    remaining < 0.145 &&
    after < 0.14 &&
    nearAfter < 0.16 &&
    before > 0.14
  )
    return { a, b, sample: result, status: 'changed' as const };

  return null;
}
