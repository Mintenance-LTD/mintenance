import { lightFeatures } from '@mintenance/shared/wall-scan/lightFeatures';
import {
  assessFrame,
  selectFrame,
} from '@mintenance/shared/wall-scan/frameSelection';

// A centred patch disappears in every second view. That is only evidence
// of a lighting change if the surrounding wall can also be matched.
// The room seed fixes the paint texture in wall coordinates.
function render({
  room = 1,
  shiftX = 0,
  shiftY = 0,
  light = false,
  tilt = 0,
  zoom = 1,
  layout = 'corner',
} = {}) {
  const cos = Math.cos(tilt) / zoom,
    sin = Math.sin(tilt) / zoom;
  const pixels = new Uint8Array(160 * 160);
  for (let y = 0; y < 160; y++) {
    for (let x = 0; x < 160; x++) {
      const u = Math.round(80 + cos * (x - 80) + sin * (y - 80)) - shiftX;
      const v = Math.round(80 - sin * (x - 80) + cos * (y - 80)) - shiftY;
      const seed =
        Math.imul(u + 257 * v, 0x45d9f3b) ^ Math.imul(room, 0x119de1f3);
      const grain =
        ((Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 24) / 255 - 0.5) * 23;
      let surface = 145 + grain;
      if (layout === 'corner') {
        surface += (u > 34 ? 10 : -28) + (v > 130 ? 37 : 0);
      } else if (layout === 'window') {
        if (u > 116 && v < 112) surface += 55;
      } else if (layout === 'tiles') {
        surface = u % 8 === 0 || v % 8 === 0 ? 80 : 150;
      }
      const r = Math.hypot(u - 80, v - 80);
      const shade = light
        ? 0.91 + 0.001 * v
        : 1 - 0.45 * Math.min(1, Math.max(0, (29 - r) / 9));
      pixels[160 * y + x] = Math.round(surface * shade);
    }
  }
  return pixels;
}

describe('two-light background alignment', () => {
  const first = render();

  it('keeps a genuine match with a small hand movement and relighting', () => {
    const second = render({ light: true, shiftX: 3, shiftY: -2 });
    expect(assessFrame(second, first)).toMatchObject({
      problem: null,
      usable: true,
      status: 'changed',
    });
  });

  it.each([
    ['another room with the same skirting and corner', { room: 2 }],
    ['a window recess in another room', { room: 3, layout: 'window' }],
    ['a horizontal pan by one fifth of the frame', { shiftX: 32 }],
    ['a vertical pan by one fifth of the frame', { shiftY: -32 }],
    ['a 15 degree roll', { tilt: Math.PI / 12 }],
    ['a change in zoom', { zoom: 1.25 }],
  ] as const)('asks for realignment after %s', (_, options) => {
    const second = render({ ...options, light: true });
    expect(assessFrame(second, first)).toMatchObject({
      problem: null,
      usable: false,
      status: 'align',
    });
  });

  it('rejects repeating tile joints without a unique anchor', () => {
    const before = render({ layout: 'tiles' });
    const after = render({ layout: 'tiles', light: true, shiftX: 24 });
    expect(assessFrame(after, before)).toMatchObject({
      problem: null,
      usable: false,
      status: 'align',
    });
  });

  it('prefers an aligned view over a sharper unrelated frame in a burst', () => {
    const valid = assessFrame(render({ light: true }), first);
    const other = assessFrame(render({ light: true, room: 2 }), first);
    expect(selectFrame([{ ...other, score: valid.score + 1 }, valid])).toEqual({
      index: 1,
      conflict: false,
    });
  });
});

// A weak trim edge reverses polarity under the second lamp. The smooth
// brightness ramp must not override the fixed corners around the target.
function relitTrim(
  dx = 0,
  dy = 0,
  light = false,
  uneven = false,
  contrast = 12
) {
  const frame = new Uint8Array(160 * 160);
  for (let i = 0; i < frame.length; i++) {
    const x = (i % 160) - dx,
      y = Math.floor(i / 160) - dy;
    const edge =
      Number(x > 37) +
      Number(y > 126) +
      Number(y < 31 && x > 90) -
      Number(x > 125 && y < 84);
    const shade = light
      ? uneven
        ? x < 80
          ? 0.5
          : 1.25
        : 1
      : Math.hypot(x - 80, y - 80) < 25
        ? 0.48
        : 1;
    const surface =
      (light ? 148 + 0.2 * y : 128) + (light ? -1 : 1) * (edge - 1) * contrast;
    frame[i] = Math.round(surface * shade);
  }
  return frame;
}

describe('low-contrast trim under different lighting', () => {
  it.each([
    [3, -2, 12],
    [6, 3, 6],
    [-4, 2, 8],
  ])('recovers a shift of (%i, %i) with contrast %i', (dx, dy, contrast) => {
    const a = relitTrim(0, 0, false, false, contrast);
    const b = relitTrim(dx, dy, true, false, contrast);
    expect(lightFeatures(a, b)).toMatchObject({
      dx,
      dy,
      crossCheck: 'changed',
    });
    expect(assessFrame(b, a)).toMatchObject({
      status: 'changed',
      usable: true,
    });
  });
  it('does not use a trim match to clear an uneven exposure', () => {
    expect(lightFeatures(relitTrim(), relitTrim(2, -3, true, true))).toEqual({
      reason: 'uneven',
    });
  });
  it('rejects movement on the search boundary', () => {
    expect(lightFeatures(relitTrim(), relitTrim(9, -2, true))).toEqual({
      reason: 'align',
    });
  });
  it.each([3, -4, 11, -11])(
    'distinguishes an actual dim trim edge from a secondary peak at shift %i',
    (dx) => {
      const a = relitTrim(0, 0, false, false, 6);
      const b = relitTrim(dx, -2, true, false, 6).map((v) =>
        Math.round(v * 0.75)
      );
      if (Math.abs(dx) > 8) {
        expect(lightFeatures(a, b)).toEqual({ reason: 'align' });
      } else {
        expect(lightFeatures(a, b)).toMatchObject({ dx, dy: -2 });
        expect(assessFrame(b, a).status).toBe('changed');
      }
    }
  );
  it('cannot infer both axes from one seam or use the target as a landmark', () => {
    const a = new Uint8Array(160 * 160);
    for (const seam of [false, true]) {
      for (let i = 0; i < a.length; i++) {
        const x = i % 160,
          y = Math.floor(i / 160);
        a[i] =
          Math.hypot(x - 80, y - 80) < 26 ? 60 : seam && x < 35 ? 110 : 140;
      }
      const b = a.map((v) => 200 - v);
      expect(lightFeatures(a, b)).toEqual({ reason: 'align' });
    }
  });
});

// The wall moves with faint trim that reverses contrast between photos.
// A short taper crossing the guide can only confirm this weak registration
// if the same two edges line up in both directions.
function tapered(dx = 0, dy = 0, rimShift = 0, gain = 1.05) {
  const lit = dx !== 0;
  return Uint8Array.from({ length: 160 * 160 }, (_, i) => {
    const u = (i % 160) - dx,
      v = Math.floor(i / 160) - dy;
    const x = u - 80,
      y = v - 80;
    const trim =
      Number(u > 37) +
      Number(v > 126) +
      Number(v < 31 && u > 90) -
      Number(u > 125 && v < 84);
    const distance = Math.abs(x - rimShift) - (15 + 0.42 * y);
    const rim =
      Math.abs(y) < 13
        ? (y % 3 === 0 ? 3.6 : 2.4) * Math.max(0, 1 - Math.abs(distance) / 2)
        : 0;
    const mark = 7 * Math.exp(-((x * x + y * y) / 400)) + rim;
    const scene = 155 + (lit ? -1 : 1) * (trim - 1) * 3;
    return Math.round(
      (scene - mark) * (lit ? gain : 0.9) * (1 + (lit ? 0.001 : -0.001) * x)
    );
  });
}

describe('faint registration under uneven light', () => {
  const first = tapered();
  it('recovers the shift in both orders with mild local parallax', () => {
    const second = tapered(4, 2, 2);
    expect(lightFeatures(first, second)).toMatchObject({
      dx: 4,
      dy: 2,
      faint: true,
    });
    expect(lightFeatures(second, first)).toMatchObject({
      dx: -4,
      dy: -2,
      faint: true,
    });
    expect(assessFrame(second, first).status).toBe('stable');
    expect(assessFrame(first, second).status).toBe('stable');
  });
  it('rejects an outline that agrees only in one direction', () => {
    const second = tapered(4, 2, 4, 1.1);
    expect(lightFeatures(first, second)).toEqual({ reason: 'align' });
    expect(lightFeatures(second, first)).toEqual({ reason: 'align' });
  });
});
