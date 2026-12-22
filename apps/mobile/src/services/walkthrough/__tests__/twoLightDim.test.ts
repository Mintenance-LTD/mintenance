import { orderedLighting } from '@mintenance/shared/wall-scan/comparison';

// The same patch is about ten grey levels darker than nearby paint. The
// lamp falls off across both axes and reverses sides between captures.
// The guide can be brighter than the distant background in both frames.
function wall(shade: number, side: number, dx = 0, dy = 0) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - dx,
      y = Math.floor(i / 160) - 80 - dy;
    const seed = Math.imul(x + 257 * y, 0x45d9f3b);
    const paint = 98 + (Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 27);
    const edge = Math.hypot(x + 0.18 * y, 1.14 * y);
    const mask = Math.max(0, Math.min(1, (22 - edge) / 4));
    const d2 = (x - 49 * side) ** 2 + (y + 25 * side) ** 2;
    const lamp = 0.5 + 1.1 * Math.exp(-d2 / 5000);
    return Math.round(paint * lamp * (1 - shade * mask));
  });
}

function results(a: Uint8Array, b: Uint8Array) {
  const forward = orderedLighting(a, b);
  const reverse = orderedLighting(b, a);
  expect(reverse.status).toBe(forward.status);
  return [forward, reverse];
}

describe.each([
  [0, 0],
  [4, -3],
])('faint contrast under opposed lamps at (%i, %i)', (dx, dy) => {
  it.each([
    [0.08, 0.08, 'stable'],
    [0.1, 0, 'changed'],
  ] as const)(
    'compares a patch changing from %f to %f',
    (before, after, expected) => {
      const first = wall(before, -1);
      const second = wall(after, 1, dx, dy);
      for (const result of results(first, second)) {
        expect(result.status).toBe(expected);
        if ('reason' in result.sample) throw new Error(result.sample.reason);
        const sign = result.a === first ? 1 : -1;
        expect(result.sample.dx).toBeCloseTo(sign * dx);
        expect(result.sample.dy).toBeCloseTo(sign * dy);
      }
    }
  );

  it('makes no finding for a bare wall when only the lamp moves', () => {
    for (const result of results(wall(0, -1), wall(0, 1, dx, dy)))
      expect(['centre', 'uncertain', 'uneven']).toContain(result.status);
  });

  it('withholds a result when a hard shadow splits the guide', () => {
    const split = wall(0.08, 1, dx, dy).map((value, i) =>
      i % 160 < 80 + dx ? Math.round(0.48 * value) : value
    );
    for (const result of results(wall(0.08, -1), split))
      expect(['centre', 'uncertain', 'uneven']).toContain(result.status);
  });
});
