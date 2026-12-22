import { localCorrection } from '@mintenance/shared/wall-scan/localCorrection';

// A broad corner shadow lifts asymmetrically on two neighbouring wall
// faces. A thin taper can remain in both views or move separately.
function lighting(dx = 0, dy = 0, bright = false, taper = true, shift = 0) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - dx,
      y = Math.floor(i / 160) - 80 - dy;
    const spread = Math.abs(x) / 48;
    const shade = bright ? 0.08 * spread : (x < 0 ? 0.5 : 0.9) * spread;
    const edge = Math.abs(
      Math.abs(x - shift) - (15 + 0.4 * y + Math.sin(y / 5))
    );
    const mark = taper ? 0.025 * Math.max(0, 1 - edge / 2) : 0;
    return Math.round((bright ? 170 : 85) * (1 + shade - mark));
  });
}

describe('local correction after registration', () => {
  const step = 3 - 4 * 160;
  it('confirms a faint taper on both walls without changing either input', () => {
    const a = lighting(),
      b = lighting(3, -4, true);
    const rawA = a.slice(),
      rawB = b.slice();
    expect(localCorrection(a, b, step, 'mixed')).toBe(true);
    expect(localCorrection(a, b, step, 'changed')).toBe(false);
    expect(a.every((v, i) => v === rawA[i])).toBe(true);
    expect(b.every((v, i) => v === rawB[i])).toBe(true);
  });
  it('keeps a smooth fading corner separate from a remaining outline', () => {
    const a = lighting(0, 0, false, false),
      b = lighting(3, -4, true, false);
    expect(localCorrection(a, b, step, 'changed')).toBe(true);
    expect(localCorrection(a, b, step, 'mixed')).toBe(false);
  });
  it.each(['changed', 'mixed'] as const)(
    'does not support %s on a conflicting or unchanged pair',
    (kind) => {
      const a = lighting();
      const exposure = a.map((v) => Math.round(v * 0.8));
      const oneSide = lighting(3, -4, true).map((v, i) =>
        i % 160 < 53 ? 240 : v
      );
      const shiftedMark = lighting(3, -4, true, true, 12);
      expect(localCorrection(a, exposure, 0, kind)).toBe(false);
      expect(localCorrection(a, oneSide, step, kind)).toBe(false);
      expect(localCorrection(a, shiftedMark, step, kind)).toBe(false);
    }
  );
});
