import {
  compareLighting,
  orderedLighting,
} from '@mintenance/shared/wall-scan/comparison';
import { lightFeatures } from '@mintenance/shared/wall-scan/lightFeatures';
import { texturedLighting } from '@mintenance/shared/wall-scan/texturedLighting';

// A lamp changes one corner of a textured wall. More than half the
// background, including the centre, sees very little extra light.
function texturedWall(dx = 0, dy = 0, light = 0, mark = 0.62) {
  const img = new Uint8Array(160 * 160);
  for (let i = 0; i < img.length; i++) {
    const x = (i % 160) - 80 - dx,
      y = Math.floor(i / 160) - 80 - dy;
    const n = Math.imul(x + 257 * y, 0x45d9f3b);
    const paint = 92 + (Math.imul(n ^ (n >>> 16), 0x45d9f3b) >>> 26);
    const pool = Math.exp(-(((x - 49) ** 2 + (y - 46) ** 2) / 720));
    const shade = Math.hypot(x, y) < 21 ? mark : 1;
    img[i] = Math.round(paint * shade * (1 + light * pool));
  }
  return img;
}
describe('local evidence of a light change', () => {
  const first = texturedWall();
  it.each([
    [0, 0],
    [4, -3],
    [-6, 2],
  ])('tracks the patch in either order at %i, %i', (dx, dy) => {
    const second = texturedWall(dx, dy, 0.25);
    expect(lightFeatures(first, second)).toEqual({ reason: 'unchanged' });
    const result = orderedLighting(first, second);
    expect(result.status).toBe('stable');
    expect(result.sample).toMatchObject({ dx, dy });
    expect(compareLighting(second, first)).toBe('stable');
  });
  it('withholds a conclusion for global gain or a camera curve even after movement', () => {
    const moved = texturedWall(4, -3);
    for (const gamma of [1, 0.8, 1.2]) {
      const edited = moved.map((v) => Math.round(210 * (v / 255) ** gamma));
      expect(texturedLighting(first, edited)).toBeNull();
      expect(texturedLighting(edited, first)).toBeNull();
    }
  });
  it('rejects a weak light change on unmarked paint and an out-of-range translation', () => {
    expect(
      texturedLighting(texturedWall(0, 0, 0, 1), texturedWall(-3, -4, 0.4, 1))
    ).toBeNull();
    expect(texturedLighting(first, texturedWall(11, 2, 0.5))).toBeNull();
  });
});
