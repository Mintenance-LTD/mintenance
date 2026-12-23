import { recoverMovement } from '@mintenance/shared/wall-scan/recoverMovement';

// Move the grain with the camera. In the lit view the shadow lifts and
// a gradual change in light is also visible on the surrounding paint.
function wall(shadow: boolean, dx = 0, dy = 0, radius = 45) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - dx;
    const y = Math.floor(i / 160) - 80 - dy;
    const grain = (Math.imul((x + 251 * y) ^ 0x359a, 0x45d9f3b) >>> 27) - 16;
    const dim = shadow && x <= 0 && x * x + y * y < radius * radius;
    return Math.round(
      (160 + grain) * (dim ? 0.4 : 1) * (shadow ? 1 : 1 + y / 400)
    );
  });
}

describe('a shadow boundary across the guide', () => {
  const shaded = wall(true);
  const lit = wall(false, 4, -3);

  it('tracks the same side and motion in both capture orders', () => {
    for (const result of [
      recoverMovement(shaded, lit),
      recoverMovement(lit, shaded),
    ]) {
      expect(result?.status).toBe('changed');
      expect(result?.a).toBe(shaded);
      expect(result?.sample).toMatchObject({ dx: 4, dy: -3 });
    }
  });

  it('withholds a reading when only the inner guide brightens', () => {
    expect(recoverMovement(wall(true, 0, 0, 14), lit)).toBeNull();
  });

  it('rejects excess motion and an exposure-only edit', () => {
    expect(recoverMovement(shaded, wall(false, 19, -14))).toBeNull();
    const brighter = shaded.map((v) => Math.round(v * 1.2));
    expect(recoverMovement(shaded, brighter)).toBeNull();
  });
});
