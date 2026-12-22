import { detailScore } from './masonryOffset';
import { WIDTH } from './lightingSupport';

// Use a short, signed Laplacian to isolate fine detail under light
// gradients. Clip the peaks so a single window edge cannot dominate.
function fineEdges(frame: Uint8Array | Float32Array, radius = 2) {
  const detail = new Float32Array(frame.length);
  const d = radius * WIDTH;
  for (let y = radius; y < WIDTH - radius; y++)
    for (let x = radius; x < WIDTH - radius; x++) {
      const i = y * WIDTH + x;
      const v =
        2 * (frame[i] ?? 0) -
        ((frame[i - radius] ?? 0) +
          (frame[i + radius] ?? 0) +
          (frame[i - d] ?? 0) +
          (frame[i + d] ?? 0)) /
          2;
      detail[i] = Math.max(-24, Math.min(24, v));
    }
  return detail;
}
function coversThreeQuadrants(mask: number) {
  // Each bit records a different quadrant.
  return [1, 2, 4, 8].filter((bit) => mask & bit).length >= 3;
}

// Real rooms can have plenty of detail on one part of the wall but bare
// paint elsewhere. Give each block its own contrast scale and one vote.
// The guide and its immediate surroundings do not vote on camera motion.
const backgroundBlocks: number[][] = [];
for (let row = 0; row < 4; row++)
  for (let col = 0; col < 4; col++) {
    if (row > 0 && row < 3 && col > 0 && col < 3) continue;
    const sites: number[] = [];
    for (let y = 17 + row * 32; y < 48 + row * 32; y += 3)
      for (let x = 17 + col * 32; x < 48 + col * 32; x += 3)
        if ((x - 80) ** 2 + (y - 80) ** 2 >= 40 ** 2) sites.push(y * WIDTH + x);
    backgroundBlocks.push(sites);
  }

function blockMatch(a: Float32Array, b: Float32Array) {
  // Reject sparse detail before searching. One seam or shelf cannot
  // constrain both axes. Search past the maximum accepted displacement.
  const active = backgroundBlocks.filter(
    (sites) => detailScore(a, a, sites, 0, 2) > 0
  );
  if (active.length < 3) return null;
  const peaks = [];
  for (let dy = -9; dy <= 9; dy++)
    for (let dx = -9; dx <= 9; dx++) {
      const step = dy * WIDTH + dx;
      let score = 0,
        strong = 0,
        quadrants = 0;
      for (const sites of active) {
        const corr = detailScore(a, b, sites, step, 2);
        score += corr;
        if (corr < 0.4) continue;
        const i = sites[0];
        if (i === undefined) continue;
        quadrants |=
          1 << (Number(i % WIDTH >= 80) + 2 * Number(i >= 80 * WIDTH));
        strong++;
      }
      peaks.push({ dx, dy, score: score / active.length, strong, quadrants });
    }
  peaks.sort((p, q) => q.score - p.score);
  const best = peaks[0];
  if (!best) return null;
  if (
    best.score < 0.3 ||
    best.strong < 3 ||
    !coversThreeQuadrants(best.quadrants) ||
    Math.max(Math.abs(best.dx), Math.abs(best.dy)) > 8
  )
    return null;
  for (const p of peaks) {
    if (best.score - p.score >= 0.09) break;
    if (Math.max(Math.abs(best.dx - p.dx), Math.abs(best.dy - p.dy)) > 1)
      return null;
  }
  return best;
}

function matchedBlocks(a: Float32Array, b: Float32Array) {
  const match = blockMatch(a, b);
  if (!match) return null;
  const reverse = blockMatch(b, a);
  const { dx, dy } = match;
  if (!reverse || dx !== -reverse.dx || dy !== -reverse.dy) return null;
  return { dx, dy };
}

export function texturedOffset(first: Uint8Array, second: Uint8Array) {
  return matchedBlocks(fineEdges(first), fineEdges(second));
}

// Average out grain, then measure broader variations in relative brightness.
// Only the block matcher sees this field. Keep the same reverse-match,
// independent-quadrant, motion and competing-peak checks at both scales.
function broadDetail(frame: Uint8Array) {
  const smooth = new Float32Array(frame.length);
  for (let y = 1; y < WIDTH - 1; y++)
    for (let x = 1; x < WIDTH - 1; x++) {
      const i = y * WIDTH + x;
      let sum = 0;
      for (let j = i - WIDTH; j <= i + WIDTH; j += WIDTH)
        sum += (frame[j - 1] ?? 0) + 2 * (frame[j] ?? 0) + (frame[j + 1] ?? 0);
      smooth[i] = 96 * Math.log(4 + sum / 12);
    }
  return fineEdges(smooth, 5);
}

export function broadOffset(first: Uint8Array, second: Uint8Array) {
  return matchedBlocks(broadDetail(first), broadDetail(second));
}
