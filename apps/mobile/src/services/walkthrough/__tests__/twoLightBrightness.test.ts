import { sampleAt } from '@mintenance/shared/wall-scan/lightingSupport';
import { assessFrame } from '@mintenance/shared/wall-scan/frameSelection';

// Sample the same paint grain as the camera moves three pixels right and two up.
let seed = 307;
const paint = new Uint8Array(168 * 168).map(() => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return 108 + (seed >>> 27);
});

function wall(mark: number, gain = 1, tilt = 0, shifted = false) {
  return new Uint8Array(160 * 160).map((_, i) => {
    const x = (i % 160) - 80 - (shifted ? 3 : 0);
    const y = Math.floor(i / 160) - 80 + (shifted ? 2 : 0);
    const value = sampleAt(paint, (84 + y) * 168 + 84 + x);
    const factor = Math.hypot(x, y) < 21 ? mark : 1;
    return Math.round(value * factor * gain * (1 + tilt * x));
  });
}

describe('two-light exposure changes', () => {
  const first = wall(0.54);
  const shifted = wall(0.54, 1, 0, true);

  it.each([0.7, 1.4])('ignores uniform gain %f after registration', (gain) => {
    const second = shifted.map((v) => Math.round(gain * v));
    expect(assessFrame(second, first)).toMatchObject({
      problem: null,
      status: 'unchanged',
      usable: false,
    });
  });

  it.each([0.85, 1.16])(
    'withholds a finding for a global tone curve of %f',
    (gamma) => {
      // A camera curve changes dark pixels proportionally more than light ones.
      const second = shifted.map((v) => Math.round(255 * (v / 255) ** gamma));
      const rating = assessFrame(second, first);
      expect(rating.problem).toBeNull();
      expect(['unchanged', 'uncertain']).toContain(rating.status);
    }
  );

  it('does not find a mark when side lighting reverses on bare paint', () => {
    const a = wall(1, 0.8, -0.003);
    const b = wall(1, 1.3, 0.002, true);
    const rating = assessFrame(b, a);
    expect(rating.problem).toBeNull();
    expect(['centre', 'uncertain', 'unchanged']).toContain(rating.status);
  });

  it.each([
    [0.7, 1.3, 0.54, 'stable'],
    [1.3, 0.7, 0.54, 'stable'],
    [0.7, 1.3, 0.77, 'mixed'],
    [1.3, 0.7, 0.77, 'mixed'],
  ] as const)(
    'compares local contrast across gains %f to %f with a remaining factor of %f',
    (before, after, factor, status) => {
      // A patch may brighten relative to the wall even when its pixels get darker.
      const a = wall(0.54, before);
      const b = wall(factor, after, 0.002, true);
      expect(assessFrame(b, a)).toMatchObject({ status, usable: true });
    }
  );
});

// Smooth painted corner with fixed registration texture away from the guide.
// A dark rim can survive even when the interior differs by only a few levels.
function corner(
  gain: number,
  depth: number,
  shape: 'outline' | 'seam' | 'one side' | 'plain' | 'filled',
  shift = 0
) {
  return new Uint8Array(160 * 160).map((_, i) => {
    const x = (i % 160) - 80 - shift;
    const y = Math.floor(i / 160) - 80;
    const width = shape === 'seam' ? 17 : 16 - y * 0.36 + Math.sin(y / 8);
    const d = (shape === 'one side' ? x : Math.abs(x)) - width;
    const rim =
      shape === 'plain' || shape === 'filled'
        ? 0
        : 0.03 * Math.max(0, 1 - Math.abs(d) / 2);
    const shade =
      shape === 'plain'
        ? depth * Math.exp(-((x / 24) ** 2))
        : d < 0
          ? depth
          : 0;
    const level =
      Math.hypot(x, y) > 54
        ? 32 + sampleAt(paint, (84 + y) * 168 + 84 + x)
        : 156 * (1 - shade - rim);
    return Math.round(level * gain * (shift ? 1 + 0.002 * x : 1));
  });
}

describe('low contrast under different exposures', () => {
  it('recognises a faint outline in either order without altering either view', () => {
    const a = corner(0.75, 0.06, 'outline');
    const b = corner(1.2, 0.05, 'outline', 2);
    const originalA = a.slice(),
      originalB = b.slice();
    expect(assessFrame(b, a).status).toBe('stable');
    expect(assessFrame(a, b).status).toBe('stable');
    expect(a.every((p, i) => p === originalA[i])).toBe(true);
    expect(b.every((p, i) => p === originalB[i])).toBe(true);
  });

  it.each(['seam', 'one side', 'plain'] as const)(
    'withholds a faint outline for %s',
    (shape) => {
      const a = corner(0.75, 0.06, shape);
      const b = corner(1.2, 0.05, shape, 2);
      expect(['centre', 'uncertain']).toContain(assessFrame(b, a).status);
    }
  );

  it('recognises a faint filled patch even without an extra dark rim', () => {
    const a = corner(0.75, 0.06, 'filled');
    const b = corner(1.2, 0.05, 'filled', 2);
    expect(assessFrame(b, a).status).toBe('stable');
  });

  it('requires the boundary in both views', () => {
    const a = corner(0.75, 0.06, 'outline');
    const b = corner(1.2, 0.05, 'plain', 2);
    expect(['centre', 'uncertain']).toContain(assessFrame(b, a).status);
  });
});
