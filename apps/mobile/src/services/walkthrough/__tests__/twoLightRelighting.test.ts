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
