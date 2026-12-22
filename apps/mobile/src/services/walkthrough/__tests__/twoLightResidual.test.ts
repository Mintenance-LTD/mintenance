import { compareLighting } from '@mintenance/shared/wall-scan/comparison';
import { lightFeatures } from '@mintenance/shared/wall-scan/lightFeatures';
import { decide, lightModel } from '@mintenance/shared/wall-scan/decision';

// Keep texture tied to the wall beyond the mark. A broad, soft shadow
// disappears from the first view as exposure and camera position change.
function wall(
  dx = 0,
  dy = 0,
  gain = 1,
  shape: 'taper' | 'oneEdge' | 'clear' = 'taper'
) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - dx;
    const y = Math.floor(i / 160) - 80 - dy;
    const h = Math.imul(x + 257 * y, 0x45d9f3b);
    const grain = ((Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 24) % 33) - 16;
    const paint = 146 + (Math.hypot(x, y) > 38 ? grain : 0);
    const rim = 16 + 0.32 * y;
    const patch =
      shape === 'taper'
        ? Math.abs(x) <= rim
        : shape === 'oneEdge' && x <= rim && x >= -45;
    const light =
      dx === 0 ? 1 - 0.45 * Math.exp(-((x / 15) ** 2)) : gain * (1 + 0.002 * x);
    return Math.round(paint * (patch ? 0.78 : 1) * light);
  });
}

describe('residual outlines after a shadow lifts', () => {
  const first = wall();

  it.each([
    [8, 4, 0.8],
    [-8, -3, 1.1],
  ])('tracks both edges at offset (%i, %i) and gain %f', (dx, dy, gain) => {
    const second = wall(dx, dy, gain);
    const sample = lightFeatures(first, second);
    expect(sample).toMatchObject({ dx, dy, crossCheck: 'uncertain' });
    expect(decide(sample, lightModel)).toBe('uncertain');
    expect(compareLighting(first, second)).toBe('mixed');
  });

  it('does not infer a remaining outline from one edge in the guide', () => {
    const second = wall(8, 4, 0.8, 'oneEdge');
    expect(compareLighting(first, second)).toBe('uncertain');
  });

  it('keeps complete clearing distinct from a residual mark', () => {
    const second = wall(8, 4, 1.1, 'clear');
    expect(compareLighting(first, second)).toBe('changed');
  });
});
