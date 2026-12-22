import { orderedLighting } from '@mintenance/shared/wall-scan/comparison';

// Two opposing lamps. The log gain changes across both axes, with a
// cross term so even the horizontal slope varies with height. Grain and
// the feathered patch are anchored to the wall when the camera shifts.
function wall(tilt: number, radius = 18, shade = 0.68, dx = 0, dy = 0) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - dx;
    const y = Math.floor(i / 160) - 80 - dy;
    const grain = (Math.imul(2351 * x - 437 * y, 567 + x * y) >>> 6) % 37;
    const edge = (Math.hypot(x, 1.2 * y) - radius + 2) / 4;
    const patch = shade + (1 - shade) * Math.max(0, Math.min(1, edge));
    const gain = Math.exp(tilt * (x / 250 + y / 330 + (x * y) / 64000));
    return Math.round((78 + grain) * patch * gain);
  });
}

function bothOrders(a: Uint8Array, b: Uint8Array) {
  const forward = orderedLighting(a, b);
  const reverse = orderedLighting(b, a);
  expect(forward.status).toBe(reverse.status);
  return [forward, reverse];
}

describe('two-dimensional lighting across a textured wall', () => {
  const tilt = 1;
  const first = wall(-tilt);

  it.each([
    [12, 0, 0, 0.68, 'stable'],
    [12, 4, -3, 1, 'changed'],
    [26, 4, -3, 0.68, 'stable'],
    [26, 0, 0, 1, 'changed'],
  ] as const)(
    'tracks radius %i at (%i, %i) with final shade %f as %s',
    (radius, dx, dy, shade, expected) => {
      const a = wall(-tilt, radius);
      const b = wall(tilt, radius, shade, dx, dy);
      for (const result of bothOrders(a, b)) {
        expect(result.status).toBe(expected);
        if ('reason' in result.sample) throw new Error(result.sample.reason);
        const sign = result.a === a ? 1 : -1;
        expect(result.sample.dx).toBeCloseTo(sign * dx);
        expect(result.sample.dy).toBeCloseTo(sign * dy);
      }
    }
  );

  it('rejects a camera tone change with no change in the lamp', () => {
    const second = wall(-tilt, 18, 0.68, 4, -3).map((v) =>
      Math.round(220 * (v / 255) ** 0.8)
    );
    for (const result of bothOrders(first, second))
      expect(result.status).toBe('unchanged');
  });

  it('rejects a hard shadow cutting across the smooth lamp gradient', () => {
    const second = wall(tilt, 18, 0.68, 4, -3).map((v, i) =>
      i % 160 < 84 ? Math.round(v / 2) : v
    );
    for (const result of bothOrders(first, second))
      expect(result.status).toBe('uneven');
  });

  it('keeps a bare wall unclassified under both light directions', () => {
    const a = wall(-tilt, 18, 1);
    const b = wall(tilt, 18, 1, 4, -3);
    for (const result of bothOrders(a, b)) expect(result.status).toBe('centre');
  });

  it.each([0.55, tilt])(
    'withholds a result when the centre clears but its rim darkens at tilt %f',
    (amount) => {
      const first = wall(-amount);
      const clear = wall(amount, 18, 1, 4, -3);
      const second = wall(amount, 18, 0.68, 4, -3).map((v, i) => {
        const r = Math.hypot((i % 160) - 84, 1.2 * (Math.floor(i / 160) - 77));
        if (r < 8) return clear[i] ?? v;
        return r < 16 ? Math.round(v * 0.8) : v;
      });
      for (const result of bothOrders(first, second))
        expect(['uncertain', 'uneven']).toContain(result.status);
    }
  );

  it('keeps the guide exposure check when the surrounding paint matches', () => {
    const second = wall(tilt, 18, 1, 4, -3).map((v, i) =>
      Math.hypot((i % 160) - 84, Math.floor(i / 160) - 77) < 19 ? 255 : v
    );
    for (const result of bothOrders(first, second))
      expect(result.status).toBe('exposure');
  });
});
