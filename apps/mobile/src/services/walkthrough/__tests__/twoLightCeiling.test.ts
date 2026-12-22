import { ceilingOutline } from '@mintenance/shared/wall-scan/ceilingOutline';

type Shape =
  'tapered' | 'trim' | 'converging' | 'seam' | 'plain' | 'soft' | 'distant';

function ceiling(shape: Shape, second = false) {
  return new Uint8Array(160 * 160).map((_, i) => {
    const x = (i % 160) - 80 - (second ? 3 : 0);
    const y = Math.floor(i / 160) - 80 + (second ? 2 : 0);
    const top = -21 + 0.16 * x + (shape === 'distant' ? -33 : 0);
    const rim = (z: number) => Math.max(0, 1 - Math.abs(y - z) / 2);
    const arc = shape === 'converging' ? 0 : 3 * Math.sin(x / 8);
    const width = shape === 'trim' ? 15 : 17 + 0.1 * x + arc;
    const mark =
      shape === 'plain'
        ? 0
        : shape === 'soft'
          ? 0.08 * Math.exp(-(((y - top) / 11) ** 2))
          : 0.07 * rim(top) + (shape === 'seam' ? 0 : 0.065 * rim(top + width));
    const wall = second ? 180 - 0.2 * x : 140 + 0.1 * x;
    return Math.round(wall * (1 - mark));
  });
}
const offset = 3 - 2 * 160;
describe('registered edges extending along a ceiling', () => {
  it('tracks a pale band where a change in side light brightens the guide', () => {
    const a = ceiling('tapered'),
      b = ceiling('tapered', true);
    expect(ceilingOutline(a, b, offset)).toBe(true);
    expect(ceilingOutline(b, a, -offset)).toBe(true);
  });
  it.each(['plain', 'trim', 'converging', 'seam', 'soft', 'distant'] as const)(
    'withholds a match for %s',
    (shape) => {
      expect(ceilingOutline(ceiling(shape), ceiling(shape, true), offset)).toBe(
        false
      );
    }
  );
  it('requires both edges in both exposures at the registered position', () => {
    const a = ceiling('tapered');
    expect(ceilingOutline(a, ceiling('seam', true), offset)).toBe(false);
    expect(ceilingOutline(a, ceiling('tapered', true), offset + 8 * 160)).toBe(
      false
    );
  });
});
