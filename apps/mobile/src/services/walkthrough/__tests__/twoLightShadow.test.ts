import { cornerShadow } from '@mintenance/shared/wall-scan/cornerShadow';
import { sharedOutline } from '@mintenance/shared/wall-scan/faintOutline';

// Two smoothly shaded walls meet inside the guide. In the second view,
// moving the lamp lifts the shadow and balances illumination on both walls.
function cornerFrame(
  left: number,
  right: number,
  { dx = 0, dy = 0, level = 100, mark = false, band = false } = {}
) {
  return new Uint8Array(160 * 160).map((_, i) => {
    const x = (i % 160) - 80 - dx;
    const y = Math.floor(i / 160) - 80 - dy;
    const side = x < 0 ? left : right;
    const wall = level * (1 + side * Math.min(1, Math.abs(x) / 48));
    const rim = Math.abs(Math.abs(x) - (19 + 0.42 * y));
    const line = mark ? 0.05 * Math.max(0, 1 - rim / 2) : 0;
    const lighting = band && x >= 20 ? 1.23 : 1;
    return Math.round(wall * lighting * (1 - line));
  });
}

describe('smooth corner shadows', () => {
  const first = cornerFrame(0.65, 0.2);
  const moved = { dx: 4, dy: -3, level: 150 };
  const step = moved.dx + 160 * moved.dy;
  const second = cornerFrame(0.12, 0.12, moved);

  it.each([
    [0.65, 0.2],
    [0.2, 0.65],
  ])(
    'follows either direction of side light (%f, %f) after registration',
    (l, r) => {
      expect(cornerShadow(cornerFrame(l, r), second, step)).toBe(true);
    }
  );

  it('does not infer clearing from gain alone', () => {
    expect(
      cornerShadow(
        first,
        cornerFrame(0.65, 0.2, { ...moved, level: 130 }),
        step
      )
    ).toBe(false);
  });

  it('requires more than a smooth trough becoming shallower', () => {
    expect(cornerShadow(cornerFrame(0.5, 0.5), second, step)).toBe(false);
  });

  it('rejects an abrupt lighting band', () => {
    expect(
      cornerShadow(
        first,
        cornerFrame(0.12, 0.12, { ...moved, band: true }),
        step
      )
    ).toBe(false);
  });

  it('preserves faint outlines under the fading shadow', () => {
    const a = cornerFrame(0.65, 0.2, { mark: true });
    const b = cornerFrame(0.12, 0.12, { ...moved, mark: true });
    expect(sharedOutline(a, b, step)).toBe(true);
    expect(cornerShadow(a, b, step)).toBe(false);
  });

  it('withholds a result if the centre is clipped in the second view', () => {
    const clipped = second.map((v, i) =>
      Math.abs((i % 160) - 80 - moved.dx) <= 5 ? 254 : v
    );
    expect(cornerShadow(first, clipped, step)).toBe(false);
  });
});
