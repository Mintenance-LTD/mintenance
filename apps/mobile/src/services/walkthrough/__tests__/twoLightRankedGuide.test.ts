import { texturedGuide } from '@mintenance/shared/wall-scan/texturedGuide';

// A shallow patch on stippled paint. The stronger lamp lights one side of
// the background, making a single wall-wide dark threshold unreliable.
function stippledWall(
  shade: number,
  lit = false,
  dx = 0,
  dy = 0,
  reverseGrain = false
) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - dx;
    const y = Math.floor(i / 160) - 80 - dy;
    const seed = Math.imul(x + 233 * y + 73, 0x45d9f3b);
    const paint = 100 + (Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 26);
    const radius = x * x + y * y;
    const patch = radius < 18 ** 2 ? shade : 1;
    const light = lit ? 1 + x / 170 : 1;
    // Keep the 100..163 intensity range while swapping dark and bright
    // grains only inside the guide. The background still registers.
    const surface = reverseGrain && radius < 10 ** 2 ? 263 - paint : paint;
    return Math.round(surface * patch * light);
  });
}

describe('local ranks under uneven background lighting', () => {
  const first = stippledWall(0.84);
  const shifted = stippledWall(0.84, true, 4, -3);

  it('finds the same shallow patch in both orders at the measured shift', () => {
    for (const [a, b] of [
      [first, shifted],
      [shifted, first],
    ] as const) {
      const reading = texturedGuide(a, b, false);
      expect(reading?.status).toBe('stable');
      const sign = reading?.a === first ? 1 : -1;
      expect(reading?.sample.dx).toBe(sign * 4);
      expect(reading?.sample.dy).toBe(sign * -3);
    }
  });

  it('rejects reversed central texture under the same patch and light', () => {
    const other = stippledWall(0.84, true, 4, -3, true);
    expect(texturedGuide(first, other, false)).toBeNull();
    expect(texturedGuide(other, first, false)).toBeNull();
  });

  it('keeps the alignment veto and rejects a disappearing patch', () => {
    expect(texturedGuide(first, shifted, true)).toBeNull();
    const bare = stippledWall(1, true, 4, -3);
    expect(texturedGuide(first, bare, false)).toBeNull();
    expect(texturedGuide(bare, first, false)).toBeNull();
  });
});
