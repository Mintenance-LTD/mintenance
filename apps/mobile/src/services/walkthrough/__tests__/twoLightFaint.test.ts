import { sampleAt } from '@mintenance/shared/wall-scan/lightingSupport';
import {
  pairedRims,
  sharedOutline,
} from '@mintenance/shared/wall-scan/faintOutline';
import { assessFrame } from '@mintenance/shared/wall-scan/frameSelection';

// The textured area outside the guide moves with the wall. Mirroring its
// grain gives a different view with a deceptively similar central shape.
let seed = 391;
const paint = new Uint8Array(208 * 208).map(() => {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed >>> 27;
});

function wall(
  kind: 'outline' | 'plain' | 'shadow' | 'junction',
  {
    dx = 0,
    dy = 0,
    gain = 0.8,
    tilt = -0.0015,
    otherWall = false,
    rimShift = 0,
  } = {}
) {
  return new Uint8Array(160 * 160).map((_, i) => {
    const x = (i % 160) - 80 - dx;
    const y = Math.floor(i / 160) - 80 - dy;
    const grain =
      Math.max(Math.abs(x), Math.abs(y)) > 48
        ? sampleAt(paint, (104 + y) * 208 + 104 + (otherWall ? -x : x)) - 16
        : 0;

    // The mark is only five grey levels darker in the dimmer view.
    const distance = Math.abs(x - rimShift) - (15 + 0.4 * y + Math.sin(y / 5));
    const rim = 0.025 * Math.max(0, 1 - Math.abs(distance) / 2);
    const mark = kind === 'outline' ? (distance < 0 ? 0.04 : 0) + rim : 0;
    const shadow =
      kind === 'shadow' || kind === 'junction'
        ? 0.09 * Math.exp(-((x / 18) ** 2))
        : 0;
    const ceiling =
      kind === 'junction' && y + 6 + 0.5 * Math.abs(x) < 0 ? 0.1 : 0;
    const level = 156 * (1 + ceiling - mark - shadow) + grain;
    return Math.round(level * gain * (1 + tilt * x));
  });
}

describe('very faint marks after diagonal reframing', () => {
  const moved = { dx: 4, dy: -3, gain: 1.15, tilt: 0.002 };
  const first = wall('outline');

  it('retains a curved rim when side lighting reverses in either order', () => {
    const second = wall('outline', moved);
    const expected = { problem: null, status: 'stable', usable: true };
    expect(assessFrame(second, first)).toMatchObject(expected);
    expect(assessFrame(first, second)).toMatchObject(expected);
  });

  it('requires more than a uniform exposure change even with a rim', () => {
    const second = wall('outline', { ...moved, tilt: -0.0015 });
    expect(assessFrame(second, first)).toMatchObject({
      problem: null,
      status: 'unchanged',
      usable: false,
    });
  });

  it.each(['plain', 'shadow', 'junction'] as const)(
    'does not report a mark on a bare wall with %s lighting or geometry',
    (kind) => {
      const rating = assessFrame(wall(kind, moved), wall(kind));
      expect(rating.problem).toBeNull();
      expect(['centre', 'uncertain', 'unchanged']).toContain(rating.status);
    }
  );

  it.each([
    ['vanishes', wall('plain', moved)],
    [
      'moves independently of the wall',
      wall('outline', { ...moved, rimShift: 10 }),
    ],
  ] as const)('withholds a persistent finding when the rim %s', (_, second) => {
    const rating = assessFrame(second, first);
    expect(rating.problem).toBeNull();
    expect(['centre', 'uncertain', 'changed']).toContain(rating.status);
  });

  it.each([
    ['a different wall', { ...moved, otherWall: true }],
    ['a large shift', { ...moved, dx: 19, dy: -14 }],
  ] as const)(
    'requires alignment for %s even with a similar rim',
    (_, view) => {
      expect(assessFrame(wall('outline', view), first)).toMatchObject({
        problem: null,
        status: 'align',
        usable: false,
      });
    }
  );
});

// A shallow arc crosses the guide, leaving most of its interior as bright
// as the wall. Render the same paint texture under two lighting gradients.
function arch(kind: 'curve' | 'joint' | 'line' | 'bare', second = false) {
  return new Uint8Array(160 * 160).map((_, i) => {
    const x = (i % 160) - 80 - (second ? 3 : 0);
    const y = Math.floor(i / 160) - 80 + (second ? 2 : 0);
    const background =
      Math.max(Math.abs(x), Math.abs(y)) > 48
        ? sampleAt(paint, (104 + y) * 208 + 104 + x) - 16
        : 0;
    const offset =
      kind === 'joint'
        ? 0.6 * Math.abs(x)
        : kind === 'line'
          ? 0
          : 0.022 * x * x;
    const distance = Math.abs(y + 8 - offset);
    const rim = kind === 'bare' ? 0 : 0.12 * Math.max(0, 1 - distance / 2);
    return Math.round(
      (156 * (1 - rim) + background) *
        (second ? 1.1 : 0.8) *
        (1 + x * (second ? 0.0016 : -0.0012))
    );
  });
}

describe('light interiors with narrow dark edges', () => {
  it('retains a matching curved rim after relighting and a shift', () => {
    const a = arch('curve'),
      b = arch('curve', true);
    expect(assessFrame(b, a).status).toBe('stable');
    expect(assessFrame(a, b).status).toBe('stable');
  });
  it.each(['line', 'joint', 'bare'] as const)(
    'rejects %s as evidence of a persistent rim',
    (kind) => {
      const a = arch(kind === 'bare' ? 'curve' : kind),
        b = arch(kind, true);
      expect(['centre', 'uncertain']).toContain(assessFrame(b, a).status);
    }
  );
});

// The dim rim is interrupted by a few stronger sections. The same weak
// response along just one side or without these anchors is insufficient.
function paleRim(second: boolean, anchors: boolean, oneSide = false) {
  return new Uint8Array(160 * 160).map((_, i) => {
    const x = (i % 160) - 80 - (second ? 2 : 0);
    const y = Math.floor(i / 160) - 80 + (second ? 3 : 0);
    const grain =
      Math.max(Math.abs(x), Math.abs(y)) > 48
        ? sampleAt(paint, (104 + y) * 208 + 104 + x) - 16
        : 0;
    const distance = Math.abs(x) - (19 - 0.55 * y);
    const depth = anchors && Math.abs(y) % 10 < 4 ? 0.025 : 0.012;
    const rim =
      oneSide && x > 0 ? 0 : depth * Math.max(0, 1 - Math.abs(distance) / 2);
    const shade = 0.06 * Math.exp(-((x / 21) ** 2));
    return Math.round(
      (164 * (1 - shade - rim) + grain) *
        (second ? 1.18 : 0.88) *
        (1 + (second ? 0.0017 : -0.0012) * x)
    );
  });
}
describe('intermittent detail along a barely visible outline', () => {
  it('tracks both flanks across weaker stretches after reframing', () => {
    const a = paleRim(false, true),
      b = paleRim(true, true);
    expect(assessFrame(b, a).status).toBe('stable');
    expect(assessFrame(a, b).status).toBe('stable');
  });
  it.each([
    [false, false],
    [true, true],
  ])(
    'requires stronger points on both sides (anchors %s, single flank %s)',
    (anchors, oneSide) => {
      expect(
        assessFrame(
          paleRim(true, anchors, oneSide),
          paleRim(false, anchors, oneSide)
        ).status
      ).toBe('centre');
    }
  );
});

// A correct translation can coexist with a misleading pool of light.
// Light in the annulus disagrees with the wider wall in several directions.
function poolOfLight(second: boolean, clear = false) {
  return new Uint8Array(160 * 160).map((_, i) => {
    const x = (i % 160) - 80 - (second ? 3 : 0);
    const y = Math.floor(i / 160) - 80 + (second ? 2 : 0);
    const r = Math.hypot(x, y);
    const wall = 132 + sampleAt(paint, (104 + y) * 208 + 104 + x) - 16;
    const bright = 1 + 0.006 * x;
    const annulus = clear ? 0.95 : 0.55;
    const light = r >= 29 && r <= 50 ? annulus : clear && r < 22 ? 1.1 : bright;
    return Math.round(wall * (second ? light : r < 22 ? 0.55 : 1));
  });
}
it('does not clear a mark based only on a texture match in uneven light', () => {
  expect(assessFrame(poolOfLight(true), poolOfLight(false))).toMatchObject({
    status: 'uneven',
    usable: false,
    problem: null,
  });
});
it('retains a strong change when nearby and distant wall readings agree', () => {
  expect(
    assessFrame(poolOfLight(true, true), poolOfLight(false))
  ).toMatchObject({
    status: 'changed',
    usable: true,
    problem: null,
  });
});

// A short outline with a few stronger segments and two pixels of
// local parallax relative to the registered background.
function shortRim(
  dx = 0,
  dy = 0,
  gain = 1,
  shift = 0,
  form: 'taper' | 'single' | 'seam' | 'flat' = 'taper'
) {
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const x = (i % 160) - 80 - dx - shift,
      y = Math.floor(i / 160) - 80 - dy;
    const span = form === 'seam' ? 15 : 15 + 0.42 * y;
    const distance = Math.abs(Math.abs(x) - span);
    const visible =
      Math.abs(y) < 13 && form !== 'flat' && (form !== 'single' || x < 0);
    const line = visible
      ? Math.max(0, 1 - distance / 2) * (y % 3 === 0 ? 3.6 : 2.4)
      : 0;
    return Math.round(gain * (157 + 0.03 * x - line));
  });
}

describe('faint boundaries at two scales', () => {
  const step = 4 - 3 * 160;
  const a = shortRim();
  it('confirms a short taper in either order when one trace is insufficient', () => {
    const b = shortRim(4, -3, 0.86, 2);
    expect(sharedOutline(a, b, step)).toBe(false);
    expect(pairedRims(a, b, step)).toBe(true);
    expect(pairedRims(b, a, -step)).toBe(true);
  });
  it.each(['flat', 'seam', 'single'] as const)(
    'rejects %s detail in matching photos',
    (form) => {
      expect(
        pairedRims(
          shortRim(0, 0, 1, 0, form),
          shortRim(4, -3, 0.86, 0, form),
          step
        )
      ).toBe(false);
    }
  );
  it('rejects a taper that moves independently of the wall', () => {
    expect(pairedRims(a, shortRim(4, -3, 0.86, 9), step)).toBe(false);
  });
});
