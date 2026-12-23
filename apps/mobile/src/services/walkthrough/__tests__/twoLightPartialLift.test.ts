import { partialLift } from '@mintenance/shared/wall-scan/partialLift';
import { registeredLevels } from '@mintenance/shared/wall-scan/lightFeatures';

// Synthetic paint with fixed grain, a broad change of lamp angle and a
// smaller pool of light covering only part of the central dark patch.
function wall(patch: boolean, lit = false, spot = false, dx = 0, dy = 0) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - dx;
    const y = Math.floor(i / 160) - 80 - dy;
    const seed = Math.imul(x + 233 * y + 73, 0x45d9f3b);
    const paint = 105 + (Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 26);
    const stain = patch && x * x + y * y < 13 ** 2 ? 0.53 : 1;
    const gradient = lit ? 1 + x / 220 : 1;
    const lift = spot ? 0.92 * Math.exp(-((x - 5) ** 2 + y * y) / 58) : 0;
    return Math.min(255, Math.round(paint * stain * (gradient + lift)));
  });
}

function read(a: Uint8Array, b: Uint8Array, dx = 0, dy = 0) {
  const raw = registeredLevels(a, b, dx, dy);
  return partialLift(a, b, raw.result ?? { reason: 'unchanged' });
}

describe('local brightening within a registered patch', () => {
  const first = wall(true);
  const second = wall(true, true, true, 4, -3);

  it('finds the same partial lift in either photo order', () => {
    expect(read(first, second, 4, -3)?.status).toBe('mixed');
    expect(read(second, first, -4, 3)?.status).toBe('mixed');
  });
  it('requires a patch to remain when a shadow clears', () => {
    const bare = wall(false, true);
    expect(read(first, bare)).toBeNull();
    expect(read(bare, first)).toBeNull();
  });
  it('ignores a broad gradient on bare or marked paint', () => {
    expect(read(wall(false), wall(false, true))).toBeNull();
    expect(read(first, wall(true, true))).toBeNull();
  });
  it('rejects exposure-only changes and unregistered previews', () => {
    const brighter = first.map((v) => Math.round(235 * (v / 235) ** 0.72));
    expect(read(first, brighter)).toBeNull();
    expect(read(brighter, first)).toBeNull();
    expect(partialLift(first, second, { reason: 'align' })).toBeNull();
    expect(read(first, wall(true, true, true, 8), 8)).toBeNull();
  });
});
