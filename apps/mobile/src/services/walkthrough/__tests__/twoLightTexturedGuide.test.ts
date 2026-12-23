import { texturedGuide } from '@mintenance/shared/wall-scan/texturedGuide';

// Grain moves with the wall. The lamp creates a strong brightness gradient
// across the background. No fixture contains pixels from real rooms.
function roughWall(shade: number, lit = false, dx = 0, dy = 0) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - dx;
    const y = Math.floor(i / 160) - 80 - dy;
    const seed = Math.imul(x + 233 * y + 73, 0x45d9f3b);
    const paint = 100 + (Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 26);
    const patch = x * x + y * y < 18 ** 2 ? shade : 1;
    const light = lit ? 1 + x / 170 : 1;
    return Math.round(paint * patch * light);
  });
}
describe('matched texture under uneven lighting', () => {
  const first = roughWall(0.55);
  const second = roughWall(0.55, true, 4, -3);
  it('finds repeated dark detail after the camera shifts in either order', () => {
    expect(texturedGuide(first, second, false)?.status).toBe('stable');
    expect(texturedGuide(second, first, false)?.status).toBe('stable');
  });
  it('requires a distinct lift to recover failed alignment', () => {
    expect(texturedGuide(first, second, true)).toBeNull();
    expect(texturedGuide(roughWall(0.3), second, true)?.status).toBe('mixed');
  });
  it('withholds a persistent reading on bare walls or when a shadow disappears', () => {
    const bare = roughWall(1, true, 4, -3);
    expect(texturedGuide(roughWall(1), bare, false)).toBeNull();
    expect(texturedGuide(first, bare, false)).toBeNull();
  });
  it('rejects uniform exposure and large movement', () => {
    expect(
      texturedGuide(
        first,
        first.map((n) => Math.round(n * 0.75)),
        false
      )
    ).toBeNull();
    expect(
      texturedGuide(first, roughWall(0.55, true, 19, -14), false)
    ).toBeNull();
  });
});
