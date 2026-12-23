import { flaredOutline } from '@mintenance/shared/wall-scan/faintOutline';
import { assessFrame } from '@mintenance/shared/wall-scan/frameSelection';
import { sampleAt } from '@mintenance/shared/wall-scan/lightingSupport';

let seed = 391;
const paint = new Uint8Array(208 * 208).map(() => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed >>> 27;
});

type Shape =
  'taper' | 'plain' | 'one' | 'disappears' | 'moves' | 'joint' | 'parallel';

// The narrow tip sits in the guide. Both flanks bend outwards beyond
// the guide. The wall moves (+2, -3) and a broad cast shadow lifts.
function wall(second: boolean, kind: Shape, vertical = 1, slope = 1.1) {
  return new Uint8Array(160 * 160).map((_, i) => {
    const x = (i % 160) - 80 - (second ? 2 : 0);
    const y = Math.floor(i / 160) - 80 + (second ? 3 : 0);
    const grain =
      Math.max(Math.abs(x), Math.abs(y)) > 48
        ? sampleAt(paint, (104 + y) * 208 + 104 + x) - 16
        : 0;
    const v = y * vertical;
    const reach =
      kind === 'joint'
        ? slope * v
        : kind === 'parallel'
          ? 7
          : 0.4 * v + 1.1 * Math.max(0, v - 17);
    const distance = Math.abs(x - (kind === 'moves' && second ? 8 : 0)) - reach;
    const visible =
      kind !== 'plain' &&
      (kind !== 'one' || x < 0) &&
      (kind !== 'disappears' || !second);
    const rim = visible ? 0.04 * Math.max(0, 1 - Math.abs(distance) / 1.25) : 0;
    const shadow = (second ? 0.04 : 0.25) * Math.exp(-((x / 21) ** 2));
    return Math.round(
      (180 + grain) * (1 - shadow - rim) * (second ? 1.1 : 0.96)
    );
  });
}

describe('a faint tip on the edge of a lifting shadow', () => {
  const step = 2 - 3 * 160;
  it.each([1, -1])(
    'recognises both flanks in either photo order (%i)',
    (vertical) => {
      const a = wall(false, 'taper', vertical);
      const b = wall(true, 'taper', vertical);
      expect(flaredOutline(a, b, step)).toBe(true);
      expect(assessFrame(b, a).status).toBe('mixed');
      expect(assessFrame(a, b).status).toBe('mixed');
    }
  );
  it.each(['plain', 'one', 'disappears', 'moves', 'parallel'] as const)(
    'preserves the shadow result for %s',
    (kind) => {
      const a = wall(false, kind);
      const b = wall(true, kind);
      expect(flaredOutline(a, b, step)).toBe(false);
      expect(assessFrame(b, a).status).toBe('changed');
    }
  );
  it.each([0.5, 0.9, 1.2, 1.6])(
    'does not use a straight joint as a flared edge (%f)',
    (slope) => {
      const a = wall(false, 'joint', 1, slope);
      const b = wall(true, 'joint', 1, slope);
      expect(flaredOutline(a, b, step)).toBe(false);
    }
  );
});
