import { compareLighting } from '@mintenance/shared/wall-scan/comparison';
import { weakChange } from '@mintenance/shared/wall-scan/weakChange';

// Only the upper left of the wall catches the lamp. The broad central
// patch and the paint grain move together when the camera shifts.
function paintedWall(marked: boolean, lamp = 0, dx = 0, dy = 0) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - dx;
    const y = Math.floor(i / 160) - 80 - dy;
    const hash = Math.imul(x + 233 * y + 617, 0x45d9f3b);
    const grain = (Math.imul(hash ^ (hash >>> 16), 0x45d9f3b) >>> 28) - 8;
    const patch = marked && Math.abs(x) < 43 && Math.abs(y) < 61 ? 40 : 0;
    return 160 + grain - patch + (x < -42 && y < -25 ? lamp : 0);
  });
}

describe('weak lighting change outside the guide', () => {
  it('confirms the steady patch in either order after camera movement', () => {
    const first = paintedWall(true);
    const second = paintedWall(true, 20, 4, -3);
    expect(weakChange(first, second)?.status).toBe('stable');
    expect(compareLighting(first, second)).toBe('stable');
    expect(compareLighting(second, first)).toBe('stable');
  });

  it('rejects a global exposure edit with movement and sensor noise', () => {
    const exposed = paintedWall(true, 0, 4, -3).map(
      (v, i) => Math.round(v * 0.8) + (i % 5) - 2
    );
    expect(weakChange(paintedWall(true), exposed)).toBeNull();
  });

  it.each([0.72, 1.35])(
    'rejects gamma %s with independent noise on both frames',
    (gamma) => {
      const source = paintedWall(true);
      function capture(power: number, seed: number) {
        return source.map((v, i) => {
          const h = Math.imul(i + 257 * seed, 0x45d9f3b);
          const noise = (Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 24) / 255;
          return Math.round(255 * (v / 255) ** power + 10 * noise - 5);
        });
      }
      const a = capture(1, 20);
      const b = capture(gamma, 44);
      expect(compareLighting(a, b)).toBe('unchanged');
      expect(compareLighting(b, a)).toBe('unchanged');
    }
  );

  it('does not turn local illumination on bare paint into a mark', () => {
    expect(
      weakChange(paintedWall(false), paintedWall(false, 20, 4, -3))
    ).toBeNull();
  });
});
