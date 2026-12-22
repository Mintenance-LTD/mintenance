import {
  assessFrame,
  selectFrame,
} from '@mintenance/shared/wall-scan/frameSelection';

function wall(markX = 80) {
  // Fixed paint texture for registration. Keep ample headroom for brighter views.
  let seed = 405;
  return new Uint8Array(160 * 160).map((_, i) => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const value = 108 + (seed >>> 27);
    const distance = Math.hypot((i % 160) - markX, Math.floor(i / 160) - 80);
    return distance < 22 ? Math.round(value * 0.55) : value;
  });
}
const marked = wall();
const bare = wall(-40);
const sideLit = bare.map((v, i) => Math.round(v * (0.8 + (i % 160) / 400)));

function harshLight(wallView: Uint8Array) {
  // Severe variation across the background without sensor clipping.
  return wallView.map((v, i) => {
    const x = i % 160;
    return Math.round(v * (x < 55 ? 0.34 : x < 105 ? 0.84 : 1.6));
  });
}

describe('two-light capture guardrails', () => {
  const plane = new Uint8Array(160 * 160).map((_, i) => 75 + (i % 160));
  const flat = new Uint8Array(160 * 160).fill(130);

  it('can recognise a centred shadow clearing under moderate side light', () => {
    expect(assessFrame(sideLit, marked)).toMatchObject({
      status: 'changed',
      usable: true,
    });
  });

  it.each([
    ['a uniform wall', flat, flat.map((v) => v + 12)],
    [
      'opposing gradients without fixed features',
      plane,
      plane.map((v) => 240 - v / 2),
    ],
    ['paint texture without a mark', bare, sideLit],
    ['a mark cut off at the edge', wall(-6), sideLit],
    ['an unchanged view', marked, marked.slice()],
    [
      'a global gain adjustment',
      marked,
      marked.map((v) => Math.round(v * 1.45)),
    ],
    ['strong bands of light with the mark gone', marked, harshLight(bare)],
    [
      'strong bands of light with the mark remaining',
      marked,
      harshLight(marked),
    ],
  ] as const)('avoids a definite finding for %s', (_, first, second) => {
    expect(assessFrame(first).problem).toBeNull();
    const rating = assessFrame(second, first);
    expect(rating.problem).toBeNull();
    // More than one safe prompt can apply. An uncertain comparison is
    // allowed through review, just never a definite lighting conclusion.
    expect(['align', 'centre', 'unchanged', 'uneven', 'uncertain']).toContain(
      rating.status
    );
  });

  it.each([0, 255])(
    'rejects clipped views at level %i in either capture',
    (level) => {
      const centre = sideLit.map((v, i) =>
        Math.hypot((i % 160) - 80, Math.floor(i / 160) - 80) < 12 ? level : v
      );
      const wide = sideLit.map((v, i) => (i % 160 < 70 ? level : v));
      for (const previous of [undefined, marked]) {
        const rejected = [wide, centre].map((view) =>
          assessFrame(view, previous)
        );
        for (const rating of rejected) {
          expect(rating.problem).not.toBeNull();
          expect(rating.usable).toBe(false);
        }
        expect(selectFrame(rejected).index).toBe(-1);
        expect(
          selectFrame([...rejected, assessFrame(sideLit, previous)]).index
        ).toBe(2);
      }
    }
  );
});

function relitWall(
  markX: number,
  radius: number,
  shade: number,
  lighting: 'even' | 'soft' | 'strong' | 'split' = 'even'
) {
  const image = new Uint8Array(160 * 160);
  for (let i = 0; i < image.length; i++) {
    // The second view moves two pixels right and three up.
    const x = (i % 160) - 80 - (lighting === 'even' ? 0 : 2);
    const y = Math.floor(i / 160) - 80 + (lighting === 'even' ? 0 : 3);
    const grain = (Math.imul(1217 * x + 251 * y, x * y + 345) >>> 5) % 31;
    const paint = 103 + grain;
    const gain =
      lighting === 'split'
        ? x < 0
          ? 0.72
          : 1.3
        : lighting === 'strong'
          ? 1 + x / 180
          : lighting === 'soft'
            ? 1 + x / 280
            : 1;
    const factor = Math.hypot(x - markX, y) < radius ? shade : 1;
    image[i] = Math.round(paint * factor * gain);
  }
  return image;
}

describe('measurements inside the guide', () => {
  const small = relitWall(6, 8, 0.52);
  it.each([
    [0.52, 'stable'],
    [1, 'changed'],
  ] as const)(
    'follows a small patch after a shift at factor %s',
    (factor, status) => {
      expect(assessFrame(relitWall(6, 8, factor, 'soft'), small)).toMatchObject(
        { status, usable: true }
      );
    }
  );
  it('keeps a patch outside the circle out of the comparison', () => {
    expect(
      assessFrame(relitWall(18, 10, 1, 'soft'), relitWall(18, 10, 0.52))
    ).toMatchObject({ status: 'centre', usable: false });
  });
  it('keeps the mark and its change in light when the wider wall has a smooth gradient', () => {
    expect(
      assessFrame(relitWall(0, 22, 0.76, 'strong'), relitWall(0, 22, 0.52))
    ).toMatchObject({ status: 'mixed', usable: true });
  });
  it('rejects an abrupt split even when one half dominates the median', () => {
    expect(assessFrame(relitWall(6, 8, 0.52, 'split'), small)).toMatchObject({
      status: 'uneven',
      usable: false,
    });
  });
});
