import {
  compareLighting,
  orderedLighting,
} from '@mintenance/shared/wall-scan/comparison';
import { masonryOffset } from '@mintenance/shared/wall-scan/masonryOffset';

// The foreground window edge changes position independently. Mortar
// joints repeat even across different walls. Only the texture is unique.
function masonry(dx = 0, dy = 0, seed = 47, tiles = false) {
  return new Uint8Array(160 * 160).map((_, i) => {
    const x = (i % 160) - dx,
      y = Math.floor(i / 160) - dy;
    const row = Math.floor(y / 17),
      joint = (x + (row % 2) * 16) % 32 < 2 || y % 17 < 2;
    let h = Math.imul(x + 257 * y, 0x45d9f3b) ^ Math.imul(seed, 0x119de1f3);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    const texture = ((h >>> 24) / 255 - 0.5) * 52;
    if (tiles) return x % 8 === 0 || y % 8 === 0 ? 92 : 168;
    const wall = 148 + texture - (joint ? 20 : 0);
    const nearWindow = x < (dx ? 22 : 31);
    return Math.round((nearWindow ? 200 : wall) * (dx ? 0.8 + 0.002 * y : 1));
  });
}

// A moving shadow brightens the mark while the background gets darker.
// The second view has lower overall exposure and a vertical light gradient.
function relitMasonry(second: boolean, shift = -10) {
  const dx = second ? shift : 0,
    dy = second ? 4 : 0;
  return masonry(dx, dy).map((v, i) => {
    const x = (i % 160) - 80 - dx,
      y = Math.floor(i / 160) - 80 - dy;
    const mark = Math.abs(x) < 16 + 0.3 * y;
    const base = Math.hypot(x, y) < 36 ? 145 : v;
    const shadow = Math.max(0, 1 - Math.abs(x) / 30);
    const exposure = second
      ? 0.8 * (1 - 0.44 * Math.tanh(y / 34))
      : 1 - 0.35 * shadow;
    return Math.round(base * exposure * (mark ? (second ? 0.8 : 0.76) : 1));
  });
}

describe('local masonry alignment', () => {
  const first = masonry();
  it.each([
    [4, -2],
    [-6, 2],
    [-10, 4],
    [4, -10],
  ])('finds translation (%i, %i) despite a change at the window', (dx, dy) => {
    const second = masonry(dx, dy);
    expect(masonryOffset(first, second)).toEqual({ dx, dy });
    expect(masonryOffset(second, first)).toEqual({ dx: -dx, dy: -dy });
  });
  it.each([-9, -10])(
    'checks the remaining mark in either order after a %ipx shift',
    (dx) => {
      const a = relitMasonry(false),
        b = relitMasonry(true, dx);
      expect(compareLighting(a, b)).toBe('mixed');
      expect(compareLighting(b, a)).toBe('mixed');
      const pair = orderedLighting(b, a);
      expect(pair.a).toBe(a);
      expect(pair.b).toBe(b);
      expect(pair.sample).toMatchObject({ dx, dy: 4, spatial: 'mixed' });
    }
  );
  it('does not recover an out-of-range mark or simple exposure change', () => {
    const a = relitMasonry(false);
    const b = relitMasonry(true, -11);
    expect(compareLighting(a, b)).toBe('align');
    expect(compareLighting(b, a)).toBe('align');
    const dimmed = a.map((v) => Math.round(v * 0.75));
    expect(compareLighting(a, dimmed)).toBe('unchanged');
  });
  it('rejects the same bond on a different wall', () => {
    expect(masonryOffset(first, masonry(4, -3, 100))).toBeNull();
    expect(masonryOffset(first, masonry(-10, 4, 57))).toBeNull();
  });
  it.each([
    [17, 1],
    [-11, 4],
    [4, 11],
    [-13, 4],
    [4, -13],
  ])('rejects excessive motion (%i, %i) in either order', (dx, dy) => {
    const second = masonry(dx, dy);
    expect(masonryOffset(first, second)).toBeNull();
    expect(masonryOffset(second, first)).toBeNull();
  });
  it.each([
    [16, 0],
    [-10, 4],
  ])('rejects repeating tiles shifted by (%i, %i)', (dx, dy) => {
    expect(
      masonryOffset(masonry(0, 0, 47, true), masonry(dx, dy, 47, true))
    ).toBeNull();
  });
  it('does not infer registration from the central patch', () => {
    const a = first.map((value, i) =>
      Math.hypot((i % 160) - 80, Math.floor(i / 160) - 80) < 30 ? value : 140
    );
    expect(masonryOffset(a, a.slice())).toBeNull();
  });
});
