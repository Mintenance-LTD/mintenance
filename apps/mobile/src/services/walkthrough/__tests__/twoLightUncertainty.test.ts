import {
  assessFrame,
  selectFrame,
} from '@mintenance/shared/wall-scan/frameSelection';
import { lightFeatures } from '@mintenance/shared/wall-scan/lightFeatures';
import { decide, lightModel } from '@mintenance/shared/wall-scan/decision';

// A patch on textured paint. Keep grain tied to the wall when the phone moves.
// Inner and outer factors model a small pool of light or a shadow within the mark.
function patch({
  shift = 0,
  inner = 0.56,
  outer = inner,
  gain = 1,
  tilt = 0,
}: {
  shift?: number;
  inner?: number;
  outer?: number;
  gain?: number;
  tilt?: number;
} = {}) {
  const pixels = new Uint8Array(160 * 160);
  for (let i = 0; i < pixels.length; i++) {
    const x = (i % 160) - 80 - shift,
      y = Math.floor(i / 160) - 80;
    const id = Math.imul(x + 257 * y, 0x45d9f3b);
    const paint = 108 + ((Math.imul(id ^ (id >>> 16), 0x45d9f3b) >>> 24) % 33);
    const r = Math.hypot(x, y);
    const strength = r < 8 ? inner : r < 22 ? outer : 1;
    pixels[i] = Math.round(paint * strength * (gain + tilt * x));
  }
  return pixels;
}
const first = patch();

describe('two-light uncertainty', () => {
  it('does not treat matching paint grain under a soft gradient as a persistent outline', () => {
    function shaded(shift: number, depth: number) {
      return patch({ inner: 1, shift }).map((v, i) => {
        const x = (i % 160) - 80 - shift;
        return Math.round(
          v *
            (1 - depth * Math.exp(-((x / 22) ** 2))) *
            (1 + shift * 0.0006 * x)
        );
      });
    }
    expect(assessFrame(shaded(3, 0.2), shaded(0, 0.3)).status).toBe(
      'uncertain'
    );
  });

  it.each([
    [0.7, 0.78, 'stable'],
    [0.65, 0.79, 'mixed'],
    [0.8, 0.93, 'uncertain'],
  ] as const)(
    'checks registered edges when the patch changes from %f to %f',
    (before, after, expected) => {
      const a = patch({ inner: before });
      const b = patch({ inner: after, shift: 3, tilt: 0.002 });
      expect(decide(lightFeatures(a, b), lightModel)).toBe('uncertain');
      // A faint textured remainder alone cannot establish a clearing shadow.
      expect(assessFrame(b, a).status).toBe(expected);
    }
  );

  it('recognises a fading shadow on smooth paint with texture outside the guide', () => {
    function shadow(shift: number, strength: number) {
      return patch({ shift, tilt: shift ? 0.002 : 0 }).map((v, i) => {
        const r = Math.hypot((i % 160) - 80 - shift, Math.floor(i / 160) - 80);
        return r < 45
          ? Math.round(125 * (1 - strength * Math.exp(-((r / 19) ** 4))))
          : v;
      });
    }
    const a = shadow(0, 0.2),
      b = shadow(3, 0.07);
    expect(decide(lightFeatures(a, b), lightModel)).toBe('uncertain');
    expect(assessFrame(b, a).status).toBe('changed');
  });

  it.each([-4, 3])(
    'does not interpret mild auto-exposure drift as new lighting at offset %i',
    (shift) => {
      const second = patch({ shift, gain: 1.04, tilt: 0.00015 });
      const rating = assessFrame(second, first);
      expect(rating.problem).toBeNull();
      expect(['unchanged', 'uncertain']).toContain(rating.status);
    }
  );

  it('withholds a conclusion when the first mark is barely darker than the wall', () => {
    const faint = patch({ inner: 0.96 });
    const second = patch({ shift: 3, inner: 1, tilt: 0.002 });
    expect(['centre', 'uncertain']).toContain(
      assessFrame(second, faint).status
    );
  });

  it('does not report a shadow lifting when the target actually gets darker', () => {
    const darker = patch({ shift: 3, inner: 0.39, tilt: 0.002 });
    const rating = assessFrame(darker, first);
    expect(rating.problem).toBeNull();
    expect(['uncertain', 'stable']).toContain(rating.status);
  });

  // At this displacement the texture match needs a second spatial check.
  // Keep partial responses distinct from complete clearing or persistence.
  const relit = { shift: 8, tilt: 0.002 };
  it.each([
    ['only the rim brightens', 0.56, 1],
    ['only the centre brightens', 1, 0.56],
  ] as const)('avoids a one-sided conclusion when %s', (_, inner, outer) => {
    const second = patch({ ...relit, inner, outer });
    expect(lightFeatures(first, second)).toMatchObject({
      dx: relit.shift,
      dy: 0,
    });
    expect(['uncertain', 'mixed']).toContain(assessFrame(second, first).status);
  });

  it.each([
    [0.65, 0.79, 'mixed'],
    [0.8, 0.93, 'uncertain'],
    [0.56, 0.39, 'uncertain'],
  ] as const)(
    'keeps the result when swapping two exposures %f and %f',
    (before, after, expected) => {
      const a = patch({ inner: before });
      const b = patch({ inner: after, shift: 3, tilt: 0.002 });
      expect(assessFrame(b, a).status).toBe(expected);
      expect(assessFrame(a, b).status).toBe(expected);
    }
  );

  it('does not rescue a one-sided change by swapping the reference', () => {
    const second = patch({ ...relit, inner: 0.56, outer: 1 });
    expect(assessFrame(first, second).status).toBe('uncertain');
    expect(assessFrame(second, first).status).toBe('uncertain');
  });

  it('detects contradictory views in a burst even if a third frame scores higher', () => {
    const clear = assessFrame(patch({ ...relit, inner: 1 }), first);
    const persistent = assessFrame(patch(relit), first);
    expect(clear.status).toBe('changed');
    expect(persistent.status).toBe('stable');
    const drift = assessFrame(patch({ shift: 2, gain: 1.03 }), first);
    const selection = selectFrame([
      clear,
      persistent,
      { ...drift, score: Math.max(clear.score, persistent.score) + 1 },
    ]);
    expect(selection.conflict).toBe(true);
  });
});
