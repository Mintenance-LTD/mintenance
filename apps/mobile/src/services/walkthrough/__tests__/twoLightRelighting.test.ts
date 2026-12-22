import { orderedLighting } from '@mintenance/shared/wall-scan/comparison';
import { consensusOffset } from '@mintenance/shared/wall-scan/consensusOffset';

// The paint grain, patch and doorway are fixed in wall coordinates.
// A lamp lights only a strip at the right, outside the central guide.
function doorway(shade: number, shift = 0, lamp = 0, exposure = 1) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - shift;
    const y = Math.floor(i / 160) - 80 + shift;
    const seed = Math.imul(x + 173 * y, 0x45d9f3b);
    const paint = 98 + (Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 27);
    const patch = Math.hypot(x + y / 4, y * 1.2) < 21 ? shade : 1;
    const spill = Math.max(0, Math.min(1, (x - 45) / 20));
    return Math.round(paint * patch * exposure * (1 + lamp * spill));
  });
}

describe('alignment under a side light', () => {
  it('recovers the same background shift when the patch clears', () => {
    const first = doorway(0.6);
    const second = doorway(1, 6, 0.4);
    expect(consensusOffset(first, second)).toEqual({ dx: 6, dy: -6 });
    expect(consensusOffset(second, first)).toEqual({ dx: -6, dy: 6 });
  });

  it('rejects a peak outside the accepted search area', () => {
    expect(consensusOffset(doorway(0.6), doorway(1, 10, 0.4))).toBeNull();
  });

  it('rejects repeated detail with several equally good offsets', () => {
    const stripes = Uint8Array.from({ length: 160 * 160 }, (_, i) =>
      i % 8 < 4 ? 80 : 140
    );
    expect(consensusOffset(stripes, stripes)).toBeNull();
  });

  it('ignores detail confined to the central guide', () => {
    const centreOnly = doorway(0.6).map((v, i) =>
      Math.hypot((i % 160) - 80, Math.floor(i / 160) - 80) < 25 ? v : 120
    );
    expect(consensusOffset(centreOnly, centreOnly)).toBeNull();
  });
});

describe('directional lighting outside the guide', () => {
  const first = doorway(0.6);

  describe.each([0, 4])('diagonal shift %i', (shift) => {
    it.each([
      [0.6, 'stable'],
      [1, 'changed'],
    ] as const)('recognises reflectance %f as %s', (shade, expected) => {
      const second = doorway(shade, shift, 0.4);
      for (const result of [
        orderedLighting(first, second),
        orderedLighting(second, first),
      ]) {
        expect(result.status).toBe(expected);
        const dx = result.a === first ? shift : -shift;
        expect(result.sample).toMatchObject({ dx: dx || 0, dy: -dx || 0 });
      }
    });

    it('rejects a small change in global exposure alone', () => {
      const second = doorway(0.6, shift, 0, 1.04);
      expect(orderedLighting(first, second).status).toBe('unchanged');
      expect(orderedLighting(second, first).status).toBe('unchanged');
    });
  });

  it.each([0.6, 1])('rejects excessive movement at reflectance %f', (shade) => {
    const second = doorway(shade, 20, 0.4);
    expect(orderedLighting(first, second).status).toBe('align');
    expect(orderedLighting(second, first).status).toBe('align');
  });
});

// Grain is fixed to the wall. Sensor noise is independent on each capture.
function noisyWall(
  shift: number,
  exposure: number,
  seed: number,
  directional = false,
  cleared = false
) {
  function pattern(i: number, salt: number) {
    const hash = Math.imul(i + 257 * salt, 0x45d9f3b);
    return (Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 24) / 255;
  }
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - shift,
      y = Math.floor(i / 160) - 80 + shift;
    const paint = 110 + 32 * pattern(x + 231 * y, 11);
    const mark = !cleared && Math.hypot(x, y) < 21 ? 0.63 : 1;
    const lamp = directional ? 1 + 0.0035 * x : 1;
    return Math.round(
      paint * mark * exposure * lamp + 6 * (2 * pattern(i, seed) - 1)
    );
  });
}

describe.each([0, 4])('sensor noise with a diagonal shift of %i', (shift) => {
  const first = noisyWall(0, 0.4, 20);
  it.each([
    [false, false, 'unchanged'],
    [true, false, 'stable'],
    [true, true, 'changed'],
  ] as const)(
    'with side light %s and clearing %s returns %s in both orders',
    (side, cleared, expected) => {
      const second = noisyWall(shift, 0.48, 23, side, cleared);
      expect(orderedLighting(first, second).status).toBe(expected);
      expect(orderedLighting(second, first).status).toBe(expected);
    }
  );
});

// Keep the central readings identical. Only the surrounding paint
// distinguishes a clearing shadow, a remaining mark and a pool of light.
function broadWall(mode: 'broad' | 'mark' | 'spot') {
  const first = new Uint8Array(160 * 160),
    second = new Uint8Array(first.length);
  let seed = 123;
  for (let i = 0; i < first.length; i++) {
    const x = (i % 160) - 80,
      y = Math.floor(i / 160) - 80,
      r = Math.hypot(x, y);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const grain = 12 * (seed / 2147483648 - 1);
    const paint = mode === 'mark' && r >= 17 ? 150 : 120;
    const before = (r < 48 ? paint : 155) + grain;
    const lift = mode === 'spot' && r >= 17 ? 15 : 24;
    first[i] = Math.round(before);
    second[i] = Math.round(before + 0.18 * x + (r < 48 ? lift : 0));
  }
  return [first, second] as const;
}

it.each([
  ['broad', 'changed'],
  ['mark', 'mixed'],
  ['spot', 'uncertain'],
] as const)(
  'checks the wall around a broad shadow (%s) in both orders',
  (mode, expected) => {
    const [first, second] = broadWall(mode);
    expect(orderedLighting(first, second).status).toBe(expected);
    expect(orderedLighting(second, first).status).toBe(expected);
  }
);
