import { frameQuality } from './frameSelection';

export const SCAN_MS = 12000;
export const SAMPLE_MS = 400;
export const SCAN_LIMIT = 6;
export const scanAdvice = {
  dark: 'Add soft light to the wall.',
  glare: 'Move away from bright reflections.',
  soft: 'Slow down and include an edge or some texture.',
  repeat: 'Move slowly to the next section.',
  kept: 'Clear view saved. Continue along the wall.',
  wait: 'Keep moving slowly.',
};

type Candidate = { time: number; score: number; tiles: Float32Array };
export type ScanHint = keyof typeof scanAdvice;

// Compare spatial layout after removing a uniform exposure offset.
function distance(a: Candidate, b: Candidate) {
  let sum = 0;
  for (let i = 0; i < a.tiles.length; i++)
    sum += (a.tiles[i]! - b.tiles[i]!) ** 2;
  return Math.sqrt(sum / a.tiles.length);
}

function describe(p: Uint8Array, time: number, score: number) {
  const tiles = new Float32Array(256);
  let total = 0,
    edges = 0,
    count = 0;
  for (let y = 0; y < 160; y++)
    for (let x = 0; x < 160; x++) {
      const i = y * 160 + x,
        v = p[i]!,
        cell = Math.floor(y / 10) * 16 + Math.floor(x / 10);
      tiles[cell] = tiles[cell]! + v / 100;
      total += v;
      if (x > 0 && y > 0) {
        const edge = Math.max(
          Math.abs(v - p[i - 1]!),
          Math.abs(v - p[i - 160]!)
        );
        if (edge >= 7) {
          edges += Math.min(edge, 45);
          count++;
        }
      }
    }
  for (let i = 0; i < tiles.length; i++)
    tiles[i] = tiles[i]! - total / p.length;
  // Require some local detail. This cannot distinguish a defocused image
  // from a featureless wall, so both get the same non-diagnostic advice.
  if (count < 28) return null;
  return { tiles, time, score: score + (0.09 * edges) / count };
}

// Return a stable slot so callers only retain full images for current winners.
export class WallScanSelector {
  private views: Candidate[] = [];
  private last = -Infinity;
  readonly counts = { dark: 0, glare: 0, soft: 0, repeat: 0, kept: 0, wait: 0 };
  private reply(hint: ScanHint, index = -1) {
    this.counts[hint]++;
    return { hint, index };
  }
  push(pixels: Uint8Array, time: number) {
    if (
      !Number.isFinite(time) ||
      time < 0 ||
      time >= SCAN_MS ||
      time - this.last < SAMPLE_MS * 0.75
    )
      return this.reply('wait');
    this.last = time;
    const quality = frameQuality(pixels);
    if (quality.problem)
      return this.reply(quality.problem === 'dark' ? 'dark' : 'glare');
    const current = describe(pixels, time, quality.score);
    if (!current) return this.reply('soft');
    const same = this.views.findIndex((v) => distance(current, v) < 5);
    // One winner per two-second interval, with a guard across boundaries.
    // A slowly moving edge can change tile contrast long before the user
    // has reached a materially different section of the wall.
    const interval = SCAN_MS / SCAN_LIMIT;
    const nearby = this.views.findIndex(
      (v) =>
        time - v.time < 1200 ||
        Math.floor(time / interval) === Math.floor(v.time / interval)
    );
    const slot = same >= 0 ? same : nearby >= 0 ? nearby : this.views.length;
    if (slot < this.views.length) {
      if (
        (nearby >= 0 && nearby !== slot) ||
        current.score <= this.views[slot]!.score + 0.15
      )
        return this.reply(same >= 0 ? 'repeat' : 'wait');
    }
    this.views[slot] = current;
    return this.reply('kept', slot);
  }
  emptyAdvice() {
    const { dark, glare, soft } = this.counts;
    return scanAdvice[
      dark > soft && dark >= glare ? 'dark' : glare > soft ? 'glare' : 'soft'
    ];
  }
}
