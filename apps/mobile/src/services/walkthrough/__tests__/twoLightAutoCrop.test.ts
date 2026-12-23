import { cropPreview, wallCrop } from '@mintenance/shared/wall-scan/autoCrop';
import {
  assessFrame,
  selectFrame,
} from '@mintenance/shared/wall-scan/frameSelection';

// Grain outside the guide moves with the wall. A broad shadow lifts
// over the same tapered patch of darker paint.
function wall(shadow: number, dx = 0, dy = 0, seed = 0) {
  return Uint8Array.from({ length: 25600 }, (_, i) => {
    const x = (i % 160) - dx,
      y = Math.floor(i / 160) - dy;
    const grain = Math.imul((x + 251 * y + seed) ^ 0x359a, 0x45d9f3b) >>> 27;
    const paint = x < 22 || x > 138 || y < 37 || y > 128 ? 145 + grain : 160;
    const mark = Math.abs(x - 80) < 10 + y / 10 ? 0.7 : 1;
    return Math.round(
      paint * mark * (1 - shadow * Math.exp(-(((x - 80) / 22) ** 2)))
    );
  });
}
describe('one shared crop for the two lighting previews', () => {
  const a = wall(0.42),
    b = wall(0.04, 2, -2);
  const crop = { left: 20, top: 40, size: 120 };
  it('keeps the same region when the photo order reverses', () => {
    expect(wallCrop(a, b, 'uneven')).toEqual({ crop, dx: 2, dy: -2 });
    expect(wallCrop(b, a, 'uneven')).toEqual({ crop, dx: -2, dy: 2 });
  });
  it('samples the specified region without rewriting the source or changing exposure', () => {
    const plane = Uint8Array.from({ length: 25600 }, (_, i) =>
      Math.floor(i / 160)
    );
    const saved = plane.slice();
    const local = cropPreview(plane, crop);
    expect(local[0]).toBe(40);
    expect(local[12800]).toBe(100);
    expect(local[25599]).toBe(159);
    expect(plane).toEqual(saved);
    expect(cropPreview(plane, { left: 0, top: 0, size: 160 })).toEqual(plane);
  });
  it('keeps poor captures and a uniform exposure edit out of the crop path', () => {
    expect(wallCrop(a, b, 'exposure')).toBeNull();
    expect(wallCrop(a, wall(0.04, 18, -13), 'uneven')).toBeNull();
    expect(wallCrop(a, wall(0.04, 2, -2, 59), 'uneven')).toBeNull();
    expect(
      wallCrop(
        a,
        a.map((n) => Math.round(n * 1.2)),
        'unchanged'
      )
    ).toBeNull();
    expect(wallCrop(a, b, 'align')).toBeNull();
  });
  it('does not combine burst results on opposite sides of the wall', () => {
    const rating = {
      ...assessFrame(a),
      usable: true,
      status: 'changed' as const,
    };
    const left = { ...rating, crop: { left: 0, top: 64, size: 96 } };
    const right = { ...rating, crop: { left: 64, top: 64, size: 96 } };
    expect(selectFrame([left, right]).conflict).toBe(true);
    expect(selectFrame([left, left]).conflict).toBe(false);
  });
});
