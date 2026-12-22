import { compactPatch } from '@mintenance/shared/wall-scan/compactPatch';
import { retainedEdges } from '@mintenance/shared/wall-scan/retainedEdges';

function preview(pixel: (x: number, y: number) => number, dx = 0, dy = 0) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) =>
    Math.round(pixel((i % 160) - 80 - dx, Math.floor(i / 160) - 80 - dy))
  );
}

describe('local contrast under changing illumination', () => {
  const flank = (x: number, y: number) => Math.abs(x) <= 15 + 0.32 * y;
  const first = preview((x, y) => (flank(x, y) ? 118 : 162));

  it('tracks both sides despite a different gain and a camera shift', () => {
    const next = preview(
      (x, y) => (flank(x, y) ? 157 : 187) * (1 + x / 500),
      4,
      -3
    );
    expect(retainedEdges(first, next, 4 - 3 * 160)).toBe(true);
    expect(retainedEdges(first, next, 0)).toBe(false);
  });
  it('requires a change in local contrast, even if exposure has changed', () => {
    const next = preview((x, y) => (flank(x, y) ? 142 : 194));
    expect(retainedEdges(first, next, 0)).toBe(false);
  });
  it('rejects a seam or fixed-width band', () => {
    const a = preview((x) => (Math.abs(x) < 12 ? 118 : 162));
    const b = preview((x) => (Math.abs(x) < 12 ? 157 : 187));
    expect(retainedEdges(a, b, 0)).toBe(false);
  });
  it('rejects a pair of high-contrast trim edges', () => {
    const trim = preview((x, y) => (flank(x, y) ? 89 : 166));
    const next = preview((x, y) => (flank(x, y) ? 149 : 194));
    expect(retainedEdges(trim, next, 0)).toBe(false);
  });
  it('requires a surviving edge on each side', () => {
    const next = preview((x, y) => (x > 0 && flank(x, y) ? 157 : 187));
    expect(retainedEdges(first, next, 0)).toBe(false);
  });
});

describe('a compact mark in a textured guide', () => {
  const shape = (x: number, y: number) =>
    ((x + 5 - y * 0.25) / 4) ** 2 + ((y - 3) / 8) ** 2 < 1;
  const marked = preview((x, y) => (shape(x, y) ? 80 : 137));
  it('recognises a small patch inside the guide at different exposures', () => {
    const next = preview((x, y) => (shape(x, y) ? 110 : 175) + 0.18 * x, 2, 3);
    expect(compactPatch(marked, next, 2 + 3 * 160)).toBe(true);
    expect(compactPatch(next, marked, -2 - 3 * 160)).toBe(true);
  });
  it('does not substitute a shifted patch or a disappeared mark', () => {
    const other = preview((x, y) => (shape(x - 10, y) ? 114 : 169));
    expect(compactPatch(marked, other, 0)).toBe(false);
    expect(
      compactPatch(
        marked,
        preview(() => 160),
        0
      )
    ).toBe(false);
  });
  it('rejects an off-guide patch, a straight edge and a dark joint', () => {
    for (const shape of [
      (x: number, y: number) => Math.hypot(x - 18, y) < 10,
      (x: number) => x < -6,
      (x: number) => Math.abs(x - 7) < 2,
    ]) {
      const a = preview((x, y) => (shape(x, y) ? 90 : 148));
      const b = preview((x, y) => (shape(x, y) ? 114 : 179));
      expect(compactPatch(a, b, 0)).toBe(false);
    }
  });
});
