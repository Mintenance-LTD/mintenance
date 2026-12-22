import { orderedLighting } from '@mintenance/shared/wall-scan/comparison';

// A broad lamp overlaps an oblique mark, so even the target and its
// immediate surroundings receive different amounts of extra light.
function wall(shade: number, lamp = 0, shift = 0) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - shift;
    const y = Math.floor(i / 160) - 80 + shift;
    const seed = Math.imul(x + 173 * y, 0x45d9f3b);
    const paint = 98 + (Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 27);
    const patch = Math.hypot(x + y / 4, y * 1.2) < 21 ? shade : 1;
    const glow = Math.exp(-(((x - 33) ** 2 + (y + 12) ** 2) / 2800));
    return Math.round(paint * patch * (1 + lamp * glow));
  });
}

// Sensor noise stays in camera coordinates while paint moves with the wall.
function capture(frame: Uint8Array, gain = 1) {
  return frame.map((v, i) => {
    const noise = ((Math.imul(i, 0x45d9f3b) >>> 11) % 5) - 2;
    return Math.round(gain * v) + noise;
  });
}

function expectBothOrders(a: Uint8Array, b: Uint8Array, expected: string) {
  expect(orderedLighting(a, b).status).toBe(expected);
  expect(orderedLighting(b, a).status).toBe(expected);
}

describe.each([0, 4])('broad lamp with diagonal shift %i', (shift) => {
  const dark = wall(0.4);

  it.each([
    [0.4, 'stable'],
    [0.7, 'mixed'],
    [1, 'changed'],
  ] as const)(
    'distinguishes remaining reflectance %f as %s',
    (shade, expected) => {
      expectBothOrders(dark, capture(wall(shade, 0.6, shift)), expected);
    }
  );

  it.each([
    [0.4, 'stable'],
    [0.7, 'mixed'],
    [0.8, 'mixed'],
    [1, 'changed'],
  ] as const)(
    'checks the local rim under a stronger lamp at shade %f',
    (shade, status) => {
      expectBothOrders(dark, wall(shade, 0.8, shift), status);
    }
  );
  it('finds no target on bare paint under the same lamp', () => {
    expectBothOrders(wall(1), capture(wall(1, 0.6, shift)), 'centre');
  });

  it('rejects a gamma curve plus noise on a deep mark', () => {
    const first = wall(0.2);
    const second = wall(0.2, 0, shift).map((value) =>
      Math.round(255 * (value / 255) ** 0.8)
    );
    expectBothOrders(first, capture(second), 'unchanged');
  });

  it('rejects global gain plus sensor noise as evidence of a new light', () => {
    expectBothOrders(dark, capture(wall(0.4, 0, shift), 1.2), 'unchanged');
  });
});
