import { consensusOffset } from './consensusOffset';
import { directionalReading, regionalLight } from './directionalLight';
import { lowContrastReading } from './lowContrast';
import { ringReading } from './ringLighting';
import { edgeOffset } from './edgeOffset';
import { broadOffset, texturedOffset } from './texturedOffset';
import { adaptiveReading } from './adaptiveLighting';
import { registeredLevels } from './lightFeatures';
import { WIDTH, contrastOf, medianOf } from './lightingSupport';

// Each tile votes once. Compare positions with the same original
// brightness, so a single global tone curve cannot supply those votes.
export function backgroundChange(
  a: Uint8Array,
  b: Uint8Array,
  step: number,
  checkLocal = false,
  shifted = false
) {
  const size = shifted ? 9 : 8;
  const origin = shifted ? 8 : 16;
  const mid = (size - 1) / 2;
  const byLevel = Array.from({ length: 256 }, () => [] as number[]);
  const blocks: number[][] = [];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if ((x - mid) ** 2 + (y - mid) ** 2 < (mid - 1) ** 2) continue;
      const block: number[] = [];
      for (let v = 0; v < 16; v += 2)
        for (let u = 0; u < 16; u += 2) {
          const i = WIDTH * (origin + 16 * y + v) + origin + 16 * x + u;
          const p = a[i] ?? 0,
            q = b[i + step] ?? 0;
          if (Math.min(p, q) < 16 || Math.max(p, q) > 240) continue;
          byLevel[p]?.push(q);
          block.push(i);
        }
      if (block.length >= 32) blocks.push(block);
    }
  const expected = byLevel.map((values) =>
    values.length >= 4 ? medianOf(values) : 0
  );
  const offsets: number[] = [];
  const consistent: number[] = [];
  for (const block of blocks) {
    const residuals: number[] = [];
    for (const i of block) {
      const predicted = expected[a[i] ?? 0];
      if (predicted) residuals.push(contrastOf(b[i + step] ?? 0, predicted));
    }
    if (residuals.length < 24) continue;
    if (checkLocal) {
      // Check two interleaved sets of matched pixels in this tile. For
      // small changes, only trust a direction seen in BOTH sets.
      const first = medianOf(residuals.filter((_, k) => k % 2 === 0)),
        second = medianOf(residuals.filter((_, k) => k % 2 !== 0));
      if (Math.abs(first - second) < 0.012)
        consistent.push((first + second) / 2);
    }
    offsets.push(medianOf(residuals));
  }
  offsets.sort((p, q) => p - q);
  // Require a spatially coherent difference over several tiles. A
  // handful of highlights or a noisy dark pixel must not qualify.
  const trim = shifted ? 3 : 2;
  if (offsets.length < (shifted ? 20 : 16)) return false;
  if ((offsets[offsets.length - 1 - trim] ?? 0) - (offsets[trim] ?? 0) >= 0.05)
    return true;
  if (!checkLocal || consistent.length < (shifted ? 30 : 24)) return false;
  consistent.sort((u, v) => u - v);
  return (
    (consistent[consistent.length - 1 - trim] ?? 0) - (consistent[trim] ?? 0) >
    0.03
  );
}

function textureReading(
  a: Uint8Array,
  b: Uint8Array,
  dx: number,
  dy: number,
  read: ReturnType<typeof registeredLevels>
) {
  if (!read.result) return null;
  const {
    result,
    initial,
    innerA,
    innerB,
    targetA,
    targetB,
    outsideA,
    outsideB,
    noise,
    scatter,
  } = read;
  const { features, relief, remaining, gain } = result;
  const step = dy * WIDTH + dx;
  const drop = features[4],
    meanChange = features[1],
    support = features[5];
  if (drop === undefined || meanChange === undefined || support === undefined)
    return null;
  if (initial < 0.1 || noise > 0.36 || scatter > 0.19) return null;
  // Use the inner mean as a cross-check on the median. A small pool of
  // light can cover less than half the guide but most of its centre.
  const average = (values: number[]) =>
    values.reduce((s, t) => s + t, 0) / values.length;
  const innerBefore = contrastOf(medianOf(outsideA), average(innerA));
  const innerAfter = contrastOf(medianOf(outsideB), average(innerB));
  const innerDrop = innerBefore - innerAfter;
  const nearA: number[] = [],
    nearB: number[] = [],
    nearGain: number[] = [];
  for (let y = -50; y <= 50; y += 2)
    for (let x = -50; x <= 50; x += 2) {
      const r = x * x + y * y;
      if (r < 30 * 30 || r > 50 * 50) continue;
      const i = (y + 80) * WIDTH + x + 80;
      nearA.push(a[i] ?? 0);
      nearB.push(b[i + step] ?? 0);
      nearGain.push(contrastOf(b[i + step] ?? 0, a[i] ?? 0));
    }
  const before = contrastOf(medianOf(nearA), targetA),
    after = contrastOf(medianOf(nearB), targetB);
  const localDrop = before - after,
    localRelief = gain + relief - medianOf(nearGain);
  // Measure the guide at two radii and against two disjoint backgrounds.
  // A dark centre that merely follows auto-exposure proves nothing.
  if (
    Math.min(remaining, innerBefore, innerAfter) > 0.1 &&
    Math.min(before, after) > 0.05 &&
    Math.max(Math.abs(drop), Math.abs(innerDrop), Math.abs(relief)) < 0.1 &&
    Math.max(Math.abs(localDrop), Math.abs(localRelief)) < 0.11 &&
    scatter < 0.09 &&
    Math.abs(meanChange) < 0.1 &&
    backgroundChange(a, b, step) &&
    backgroundChange(b, a, -step)
  )
    return { a, b, sample: result, status: 'stable' as const };
  if (
    Math.min(drop, innerDrop) < 0.18 ||
    relief < 0.12 ||
    Math.min(localDrop, localRelief) < 0.05 ||
    meanChange < 0.1 ||
    Math.min(initial, innerBefore) < 0.1
  )
    return null;
  // A pool of light or a dark band around the guide can invert the
  // measured local contrast even when the wider wall hardly changes.
  if (
    Math.abs(after - remaining) > 0.25 ||
    Math.abs(localRelief - relief) > 0.3
  )
    return null;
  const residual = Math.max(remaining, innerAfter, after);
  if (residual < 0.1 && (residual < 0.04 || (relief > 0.18 && support >= 0.65)))
    return { a, b, sample: result, status: 'changed' as const };
  // When most of a deep mark remains, the darker view might simply
  // be a deepening shadow. Require the loss to exceed the remainder.
  if (
    Math.min(remaining, innerAfter, after) > 0.14 &&
    Math.min(drop, innerDrop, relief) > remaining &&
    support >= 0.65
  )
    return { a, b, sample: result, status: 'mixed' as const };
  return null;
}

// A painted wall may have no grain but still have two fixed edges. Require
// exactly the same shift from both orders of the faint-edge search.
function matchedEdges(a: Uint8Array, b: Uint8Array, strong = false) {
  const first = edgeOffset(a, b, strong ? undefined : 'faint');
  if (!first) return null;
  const second = edgeOffset(b, a, strong ? undefined : 'faint');
  return second && second.dx === -first.dx && second.dy === -first.dy
    ? first
    : null;
}

export function texturedLighting(a: Uint8Array, b: Uint8Array) {
  const fine = texturedOffset(a, b);
  const offset = fine ?? broadOffset(a, b) ?? matchedEdges(a, b);
  // Strong architectural lines can be lost among weak shadow edges.
  // Use the stronger-only search just to confirm persistence in both views.
  const lines = offset ? null : matchedEdges(a, b, true);
  const consensus = offset ? null : consensusOffset(a, b);
  // An isolated straight edge can leave the shift along it ambiguous.
  // Reject competing positions and prefer the multi-region estimate on a tie.
  if (
    lines &&
    consensus &&
    Math.max(
      Math.abs(lines.dx - consensus.dx),
      Math.abs(lines.dy - consensus.dy)
    ) > 1
  )
    return null;
  const match = offset ?? consensus ?? lines;
  if (!match) return null;
  const { dx, dy } = match;
  // Every fallback uses the same aligned pixels. Compute the medians
  // once per direction and retain them only for this comparison.
  const direct = registeredLevels(a, b, dx, dy, undefined, true);
  const inverse = registeredLevels(b, a, -dx, -dy, undefined, true);
  if (!direct.result && !inverse.result) return null;
  if (fine) {
    const forward = textureReading(a, b, dx, dy, direct);
    const reverse = textureReading(b, a, -dx, -dy, inverse);
    if (forward && reverse && forward.status !== reverse.status) return null;
    if (forward || reverse) return forward ?? reverse;
  }
  const step = dy * WIDTH + dx;
  if (
    !backgroundChange(a, b, step, true) ||
    !backgroundChange(b, a, -step, true)
  ) {
    // A narrow change can fall on tile boundaries. Move the entire grid
    // by half a tile, require an extra supporting tile at each end and
    // accept only an independently persistent mark in both directions.
    if (!fine && !consensus) return null;
    const shifted =
      backgroundChange(a, b, step, true, true) &&
      backgroundChange(b, a, -step, true, true);
    if (!shifted && !regionalLight(a, b, step)) return null;
    const f = adaptiveReading(a, b, dx, dy, direct),
      r = adaptiveReading(b, a, -dx, -dy, inverse);
    return f?.status === 'stable' && r?.status === 'stable' ? f : null;
  }
  const first = adaptiveReading(a, b, dx, dy, direct);
  const second = adaptiveReading(b, a, -dx, -dy, inverse);
  if (
    !offset &&
    (!consensus || first?.status === 'stable' || second?.status === 'stable')
  )
    return first?.status === 'stable' && second?.status === 'stable'
      ? first
      : null;
  if (first && second && first.status !== second.status) return null;
  if (first || second) return first ?? second;
  // With only the tile match, the ring median can follow a shadow.
  // Require a lift in every direction for a mixed result. Any stable
  // result on this path already needed both adaptive readings above.
  if (!offset) {
    const p = directionalReading(a, b, dx, dy, direct),
      q = directionalReading(b, a, -dx, -dy, inverse);
    if (p && q && p.status !== q.status) return null;
    const value = p ?? q;
    return value?.status === 'mixed' ? value : null;
  }
  const forward = ringReading(a, b, dx, dy, direct);
  const reverse = ringReading(b, a, -dx, -dy, inverse);
  if (forward && reverse && forward.status !== reverse.status) return null;
  if (forward || reverse) return forward ?? reverse;
  const f = lowContrastReading(a, b, dx, dy, direct),
    r = lowContrastReading(b, a, -dx, -dy, inverse);
  if (f && r && f.status !== r.status) return null;
  if (f || r) return f ?? r;
  const left = directionalReading(a, b, dx, dy, direct),
    right = directionalReading(b, a, -dx, -dy, inverse);
  if (left && right && left.status !== right.status) return null;
  return left ?? right;
}
