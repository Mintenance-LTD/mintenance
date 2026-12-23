import { WIDTH } from './lightingSupport';

// The log makes a multiplicative lighting change additive. Curvature at a
// fixed spacing then cancels smooth ramps, without needing to decide
// which exposure is "correct". Saturate very strong responses at trim.
function wallCurvature(frame: Uint8Array, d: number) {
  const a = Float32Array.from(frame, (v) => Math.log(v + 10) * 120),
    z = new Float32Array(frame.length);

  for (let y = d; y < WIDTH - d; y++)
    for (let x = d; x < WIDTH - d; x++) {
      const i = WIDTH * y + x;
      const c =
        4 * (a[i] ?? 0) -
        (a[i - d] ?? 0) -
        (a[i + d] ?? 0) -
        (a[i - WIDTH * d] ?? 0) -
        (a[i + WIDTH * d] ?? 0);
      z[i] = c / (12 + Math.abs(c));
    }
  return z;
}

// Stagger the sampling lattice to cover all row and column phases. Leave
// the target and its measurement ring out of the reference sites.
const consensusTiles = Array.from({ length: 36 }, (_, n) => {
  const x = 20 + 20 * (n % 6),
    y = 20 + 20 * Math.floor(n / 6);
  const sites: number[] = [];
  for (let v = y; v < y + 20; v++)
    for (let u = x + ((v * 3) % 4); u < x + 20; u += 4) {
      if ((v - 80) ** 2 + (u - 80) ** 2 > 36 ** 2) sites.push(v * WIDTH + u);
    }
  return { sites, region: Number(x >= 80) + 2 * Number(y >= 80) };
}).filter((t) => t.sites.length >= 25);

function consensusPeak(a: Float32Array, b: Float32Array) {
  const tiles = consensusTiles.map(({ sites, region }) => ({
    sites,
    region,
    aa: sites.reduce((s, i) => s + (a[i] ?? 0) ** 2, 0),
  }));
  // Look farther than we accept, so a partial peak at the edge can veto.
  const peaks = [];
  for (let dy = -12; dy <= 12; dy++)
    for (let dx = -12; dx <= 12; dx++) {
      let sum = 0,
        strong = 0,
        mask = 0;
      const step = dy * WIDTH + dx;
      for (const { sites, region, aa } of tiles) {
        let ab = 0,
          bb = 0;
        for (const i of sites) {
          const v = b[i + step] ?? 0;
          ab += (a[i] ?? 0) * v;
          bb += v * v;
        }
        // Normalise each tile separately so one bright edge cannot dominate.
        const score = ab / Math.sqrt((aa + 0.01) * (bb + 0.01));
        sum += score;
        if (score > 0.45) {
          strong++;
          mask |= 1 << region;
        }
      }
      peaks.push({ dx, dy, score: sum / tiles.length, strong, mask });
    }
  peaks.sort((p, q) => q.score - p.score);
  const top = peaks[0];
  if (!top) return null;
  const regions = [1, 2, 4, 8].filter((bit) => top.mask & bit).length;
  if (
    top.score < 0.2 ||
    top.strong < 5 ||
    regions < 3 ||
    Math.max(Math.abs(top.dx), Math.abs(top.dy)) > 8
  )
    return null;
  const rival = peaks.find(
    (p) => Math.max(Math.abs(p.dx - top.dx), Math.abs(p.dy - top.dy)) > 2
  );
  if (!rival) return null;
  const gap = top.score - rival.score;
  return gap >= 0.05 ? { ...top, gap } : null;
}

export function consensusOffset(
  a: Uint8Array,
  b: Uint8Array,
  spacing: 4 | 8 = 4
): { dx: number; dy: number } | null {
  if (a.length !== WIDTH * WIDTH || b.length !== a.length) return null;
  const first = wallCurvature(a, spacing),
    second = wallCurvature(b, spacing);
  const f = consensusPeak(first, second);
  if (!f) return null;
  const r = consensusPeak(second, first);
  if (!r || Math.max(Math.abs(f.dx + r.dx), Math.abs(f.dy + r.dy)) > 1)
    return null;
  // At the wider spacing require a distinct peak in all four quadrants.
  if (
    spacing === 8 &&
    [f, r].some(
      (p) => p.score < 0.3 || p.mask !== 15 || p.strong < 8 || p.gap < 0.07
    )
  )
    return null;
  // Break a one-pixel tie in favour of the better isolated peak, independent
  // of which photo the user chose first.
  if (f.gap === r.gap && (f.dx !== -r.dx || f.dy !== -r.dy)) return null;
  return f.gap >= r.gap
    ? { dx: f.dx, dy: f.dy }
    : { dx: 0 - r.dx, dy: 0 - r.dy };
}
