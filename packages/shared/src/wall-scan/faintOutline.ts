import { sampleAt, contrastOf, medianOf, WIDTH } from './lightingSupport';

// Look for a narrow dark rim relative to the flanks in each exposure.
// A vertical average reduces pixel noise. Ignore hard trim and clipping.
function stripe(frame: Uint8Array, i: number, radius: number) {
  if (!radius) return sampleAt(frame, i);
  if (radius === 2)
    return (
      (sampleAt(frame, i - 2 * WIDTH) +
        sampleAt(frame, i - WIDTH) +
        sampleAt(frame, i) +
        sampleAt(frame, i + WIDTH) +
        sampleAt(frame, i + 2 * WIDTH)) /
      5
    );
  return (
    (sampleAt(frame, i - WIDTH) +
      sampleAt(frame, i) +
      sampleAt(frame, i + WIDTH)) /
    3
  );
}
function rimAt(frame: Uint8Array, i: number, side: number, radius: number) {
  const v = stripe(frame, i, radius);
  if (v < 45 || v > 240) return 0;
  const inside = stripe(frame, i - 3 * side, radius),
    outside = stripe(frame, i + 3 * side, radius);
  const contrast = Math.min(
    contrastOf((inside + outside) / 2, v),
    contrastOf(outside, v)
  );
  if (
    contrast <= 0.004 ||
    Math.abs(contrastOf(outside, inside)) >= 0.13 ||
    Math.abs(
      contrastOf(
        stripe(frame, i + 6 * side, radius),
        stripe(frame, i - 6 * side, radius)
      )
    ) >= 0.2
  )
    return 0;
  return contrast;
}

export function smoothPaint(frame: Uint8Array, step: number) {
  const noise: number[] = [];
  for (let y = -42; y <= 42; y += 2)
    for (let x = -42; x <= 42; x += 2) {
      if (Math.abs(x) <= 6 || x * x + y * y >= 44 * 44) continue;
      const i = (80 + y) * WIDTH + 80 + x + step,
        v = sampleAt(frame, i);
      const average =
        (sampleAt(frame, i - 1) +
          sampleAt(frame, i + 1) +
          sampleAt(frame, i - WIDTH) +
          sampleAt(frame, i + WIDTH)) /
        4;
      noise.push(Math.abs(v - average) / (v + 4));
    }
  return medianOf(noise) < 0.006;
}

// Estimate the unmarked level by pairing wall pixels either side of the
// guide. The midpoint cancels a linear lighting gradient across the wall.
export function flankContrast(frame: Uint8Array, step: number, target: number) {
  const samples: number[] = [];
  for (let y = -10; y <= 10; y += 2) {
    const i = (80 + y) * WIDTH + 80 + step;
    for (let x = 28; x <= 40; x += 2)
      samples.push((sampleAt(frame, i - x) + sampleAt(frame, i + x)) / 2);
  }
  return contrastOf(medianOf(samples), target);
}

type Run = {
  centreX?: number;
  sixthX?: number;
  startX: number;
  startY: number;
  endY: number;
  length: number;
  anchors: number;
  drift: number;
};

// Follow the same rim in both photographs. Permit a one-row interruption
// and a one-pixel difference in the position of a soft line.
function traceSide(
  a: Uint8Array,
  b: Uint8Array,
  step: number,
  side: number,
  threshold: number,
  radius = 1,
  vertical = 1
) {
  let previous: (Run | undefined)[] = [],
    older: (Run | undefined)[] = [];
  const best: (Run | undefined)[] = [];
  for (let y = -44; y <= 44; y++) {
    const row: (Run | undefined)[] = [];
    for (let x = 5; x <= 40; x++) {
      const i = (80 + y * vertical) * WIDTH + 80 + side * x,
        j = i + step;
      const first = rimAt(a, i, side, radius);
      if (first <= threshold) continue;
      const second = Math.max(
        rimAt(b, j, side, radius),
        rimAt(b, j - 1, side, radius),
        rimAt(b, j + 1, side, radius)
      );
      if (second <= threshold) continue;
      let lead: Run | undefined;
      for (let k = x - 2; k <= x + 2; k++) {
        const candidate = previous[k] ?? older[k];
        if (candidate && (!lead || candidate.length > lead.length))
          lead = candidate;
      }
      const run = {
        centreX: y === 0 ? x : lead?.centreX,
        sixthX: lead && y - lead.startY === 6 ? x : lead?.sixthX,
        startX: lead?.startX ?? x,
        drift: Math.abs(x - (lead?.startX ?? x)),
        anchors: (lead?.anchors ?? 0) + Number(Math.min(first, second) > 0.01),
        startY: lead?.startY ?? y,
        endY: y,
        length: (lead?.length ?? 0) + 1,
      };
      row[x] = run;
      // Ignore a straight vertical seam or a short section of moulding.
      if (run.drift < 6) continue;
      const direction = Number(x > run.startX);
      if (run.length > (best[direction]?.length ?? 0)) best[direction] = run;
    }
    older = previous;
    previous = row;
  }
  return best;
}

// A narrow tip may be inside the guide but both rims can start beyond
// the centre row. Follow them out from the guide in either vertical
// direction. A straight V (trim joint) has no bend away from its chord.
export function flaredOutline(a: Uint8Array, b: Uint8Array, step: number) {
  if (!smoothPaint(a, 0) || !smoothPaint(b, step)) return false;
  for (const vertical of [1, -1]) {
    const flank = (side: number) => {
      const run = traceSide(a, b, step, side, 0.008, 1, vertical)[1];
      if (
        !run ||
        !run.sixthX ||
        run.length < 15 ||
        run.drift < 10 ||
        run.startX ** 2 + run.startY ** 2 > 14 ** 2 ||
        run.anchors * 3 < run.length * 2
      )
        return;
      // The trace can follow one side of a wider line. Locate its centre
      // with the shared contrast so pixel rounding cannot bend a joint.
      const centre = (x: number, y: number) => {
        let mass = 0,
          moment = 0;
        for (let k = x - 2; k <= x + 2; k++) {
          const i = (80 + y * vertical) * WIDTH + 80 + k * side;
          const j = i + step;
          const w = Math.min(
            rimAt(a, i, side, 1),
            Math.max(
              rimAt(b, j - 1, side, 1),
              rimAt(b, j, side, 1),
              rimAt(b, j + 1, side, 1)
            )
          );
          mass += w;
          moment += w * k;
        }
        return moment / mass; // the trace already has a positive vote at x
      };
      const start = centre(run.startX, run.startY);
      const end = centre(run.startX + run.drift, run.endY);
      const bend =
        start +
        (6 * (end - start)) / (run.endY - run.startY) -
        centre(run.sixthX, run.startY + 6);
      if (bend >= 0.75) return { startY: run.startY, bend };
    };
    const left = flank(-1);
    if (!left) continue;
    const right = flank(1);
    if (
      right &&
      Math.abs(left.startY - right.startY) <= 4 &&
      left.bend + right.bend >= 3
    )
      return true;
  }
  return false;
}

// A barely visible rim needs a long path through the guide. Require some
// ordinary-contrast anchors in both views. For rounded marks with less
// horizontal travel, demand more rows and more anchors on each flank.
function sustained(run: Run) {
  return (
    run.length >= 36 &&
    run.anchors >= 5 &&
    (run.drift >= 18 || (run.length >= 48 && run.anchors * 4 >= run.length))
  );
}

export function sharedOutline(a: Uint8Array, b: Uint8Array, step: number) {
  if (!smoothPaint(a, 0) || !smoothPaint(b, step)) return false;
  // Small parallax can offset a faint boundary relative to background trim.
  // For a residual shift, demand much longer matching paths on both sides.
  for (const weak of [false, true])
    for (const offset of [0, -3, 3]) {
      const min = !weak && offset === 0 ? 18 : 36;
      const threshold = weak ? 0.004 : 0.01;
      const left = traceSide(a, b, step + offset, -1, threshold);
      if (!left.some((p) => p && p.length >= min)) continue;
      const right = traceSide(a, b, step + offset, 1, threshold);
      for (let d = 0; d < 2; d++) {
        const l = left[d],
          r = right[d];
        if (!l || !r || l.length < min || r.length < min) continue;
        const top = Math.max(l.startY, r.startY),
          bottom = Math.min(l.endY, r.endY);
        if (weak) {
          if (
            top <= 0 &&
            bottom >= 0 &&
            bottom - top >= 24 &&
            sustained(l) &&
            sustained(r)
          )
            return true;
        } else if (bottom - top >= min / 2 && top <= 20 && bottom >= -20)
          return true;
      }
    }
  return false;
}

// A pale interior can be as bright as the wall. A curved dark rim across
// the guide can still identify it. Compare above and below the line so
// an isolated step (shelf, skirting or ceiling) cannot supply a vote.
function arcDepth(frame: Uint8Array, i: number, d: number) {
  function horizontal(j: number) {
    return (
      (sampleAt(frame, j - 1) + sampleAt(frame, j) + sampleAt(frame, j + 1)) / 3
    );
  }
  const v = horizontal(i);
  if (v < 45 || v > 235) return 0;
  const outside = horizontal(i - 5 * d),
    inside = horizontal(i + 5 * d);
  if (
    Math.abs(contrastOf(outside, inside)) > 0.17 ||
    Math.abs(contrastOf(horizontal(i - 8 * d), outside)) > 0.06
  )
    return 0;
  return Math.min(contrastOf(outside, v), 2 * contrastOf(inside, v));
}

export function sharedArc(a: Uint8Array, b: Uint8Array, step: number) {
  for (const d of [WIDTH, -WIDTH]) {
    const bands = Array.from({ length: 5 }, () => [] as number[]);
    let prevX = -30,
      prevY = 0,
      connected = 0;
    for (let x = -25; x <= 25; x++) {
      let best = 0.055,
        row = 0;
      for (let y = -15; y <= 15; y++) {
        const i = 80 * WIDTH + 80 + x + y * d,
          j = i + step;
        const first = arcDepth(a, i, d);
        if (first <= best) continue;
        const second = Math.max(
          arcDepth(b, j, d),
          arcDepth(b, j - d, d),
          arcDepth(b, j + d, d)
        );
        const score = Math.min(first, second);
        if (score > best && score * 2 >= Math.max(first, second)) {
          row = y;
          best = score;
        }
      }
      if (best <= 0.055) continue;
      sampleAt(bands, Math.floor(((x + 25) * 5) / 51)).push(row);
      if (x - prevX <= 2 && Math.abs(row - prevY) <= 3) connected++;
      prevX = x;
      prevY = row;
    }
    // Cover at least four fifths of the width. Demand curvature on both
    // sides of a central crest, excluding straight joints and sharp Vs.
    if (connected < 40 || bands.some((band) => band.length < 6)) continue;
    const heights = bands.map(
      (band) => band.reduce((sum, row) => sum + row, 0) / band.length
    );
    const crest = sampleAt(heights, 2);
    // Average the bend across both flanks so small shifts of the apex
    // within the central band do not change the decision.
    const innerRise = sampleAt(heights, 1) + sampleAt(heights, 3) - 2 * crest;
    const outerRise =
      sampleAt(heights, 0) +
      sampleAt(heights, 4) -
      sampleAt(heights, 1) -
      sampleAt(heights, 3);
    if (
      Math.abs(crest) <= 12 &&
      outerRise >= 2 * innerRise &&
      [0, 4].every((k) => {
        const mid = sampleAt(heights, (k + 2) / 2),
          edge = sampleAt(heights, k);
        return edge - crest >= 7 && mid >= crest && edge - mid > mid - crest;
      })
    )
      return true;
  }
  return false;
}

// Rounding can interrupt a thin rim after an exposure change. Confirm it
// at two vertical scales. Both sides must cross the centre row in the same
// places, travel in the same direction and have stronger anchors.
export function pairedRims(a: Uint8Array, b: Uint8Array, step: number) {
  if (!smoothPaint(a, 0) || !smoothPaint(b, step)) return false;
  for (const shift of [0, -2, 2]) {
    for (const fine of [false, true]) {
      const aligned = step + shift;
      const first = traceSide(a, b, aligned, -1, fine ? 0.004 : 0.008);
      for (const d of [0, 1]) {
        const l = first[d];
        if (!l || l.length < 18 || !l.centreX || l.anchors < 5) continue;
        const r = traceSide(a, b, aligned, 1, fine ? 0.004 : 0.008)[d];
        if (!r || r.length < 18 || !r.centreX || r.anchors < 5) continue;
        const other = (side: number) =>
          traceSide(a, b, aligned, side, fine ? 0.006 : 0.008, fine ? 0 : 2)[d];
        const u = other(-1),
          v = other(1);
        if (!u || !v || !u.centreX || !v.centreX) continue;
        if (
          Math.max(
            Math.abs(l.centreX - u.centreX),
            Math.abs(r.centreX - v.centreX)
          ) > 3
        )
          continue;
        const runs = [l, r, u, v];
        if (
          runs.some((p) => p.length < 18) ||
          u.anchors * 2 < u.length ||
          v.anchors * 2 < v.length
        )
          continue;
        const span =
          Math.min(...runs.map((t) => t.endY)) -
          Math.max(...runs.map((t) => t.startY));
        if (span >= 12) return true;
      }
    }
  }
  return false;
}
