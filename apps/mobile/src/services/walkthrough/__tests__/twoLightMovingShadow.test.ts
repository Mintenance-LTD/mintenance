import { compareLighting } from '@mintenance/shared/wall-scan/comparison';
import { lightFeatures } from '@mintenance/shared/wall-scan/lightFeatures';

// The paint grain and central patch move with the camera. A hard shadow
// at the right and bottom of the wall moves another three pixels as the
// light shifts. The strongest background gradients follow that shadow.
function wall(dx: number, dy: number, shadowShift: number) {
  const image = new Uint8Array(160 * 160);
  for (let i = 0; i < image.length; i++) {
    const x = (i % 160) - 80 - dx;
    const y = Math.floor(i / 160) - 80 - dy;
    const n = Math.imul(x + 257 * y, 0x45d9f3b);
    const paint = 160 + (Math.imul(n ^ (n >>> 16), 0x45d9f3b) >>> 27);
    const shadow = Math.max(x, y) > 47 + shadowShift ? 110 : 0;
    const patch = Math.hypot(x, y) < 21 ? 0.62 : 1;
    const light = shadowShift ? 1 + 0.002 * x : 1;
    image[i] = Math.round((paint - shadow) * patch * light);
  }
  return image;
}

describe('registration under a moving shadow', () => {
  const first = wall(0, 0, 0);
  it.each([
    [0, 0],
    [-4, 2],
  ])('follows the paint at (%i, %i) in either order', (dx, dy) => {
    const second = wall(dx, dy, 3);
    expect(lightFeatures(first, second)).toMatchObject({ dx, dy });
    expect(lightFeatures(second, first)).toMatchObject({
      dx: 0 - dx,
      dy: 0 - dy,
    });
    expect(compareLighting(first, second)).toBe('stable');
    expect(compareLighting(second, first)).toBe('stable');
  });

  it('still rejects excessive camera movement', () => {
    expect(compareLighting(first, wall(10, 1, 3))).toBe('align');
  });
});
