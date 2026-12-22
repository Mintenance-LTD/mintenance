import { sampleAt, WIDTH, contrastOf } from './lightingSupport';

// A tapered band can run along a ceiling and curve past the guide, leaving
// the centre lighter than the wider wall. Trace its two boundaries together.
type CeilingColumn = {
  x: number;
  top: number;
  bottom: number;
  strong: boolean;
};

function ceilingLevel(frame: Uint8Array, i: number) {
  return (
    (sampleAt(frame, i - 1) + sampleAt(frame, i) + sampleAt(frame, i + 1)) / 3
  );
}

function ceilingRim(frame: Uint8Array, i: number) {
  const level = ceilingLevel(frame, i);
  if (level < 50 || level > 235) return 0;
  const above = ceilingLevel(frame, i - 3 * WIDTH),
    below = ceilingLevel(frame, i + 3 * WIDTH);
  if (Math.abs(contrastOf(above, below)) > 0.2) return 0;
  return contrastOf((above + below) / 2, level);
}

// The lower rim must be darker than the paint on both sides. A simple
// transition between wall and ceiling cannot supply that evidence.
function ceilingDepth(frame: Uint8Array, i: number) {
  return contrastOf(
    Math.min(
      ceilingLevel(frame, i - 3 * WIDTH),
      ceilingLevel(frame, i + 3 * WIDTH)
    ),
    ceilingLevel(frame, i)
  );
}

function ceilingColumn(a: Uint8Array, b: Uint8Array, step: number, x: number) {
  const peaks: { y: number; score: number }[] = [];
  for (let y = -44; y <= 36; y++) {
    const i = (80 + y) * WIDTH + 80 + x,
      j = i + step;
    const first = ceilingRim(a, i);
    if (first < 0.018) continue;
    const score = Math.min(
      first,
      Math.max(
        ceilingRim(b, j),
        ceilingRim(b, j - WIDTH),
        ceilingRim(b, j + WIDTH)
      )
    );
    if (score < 0.018) continue;
    const prev = peaks[peaks.length - 1];
    if (prev && y - prev.y <= 2) {
      if (score > prev.score) peaks[peaks.length - 1] = { y, score };
    } else peaks.push({ y, score });
  }
  if (peaks.length < 2) return null;
  const upper = sampleAt(peaks, 0),
    lower = sampleAt(peaks, peaks.length - 1);
  const width = lower.y - upper.y;
  if (width < 8 || width > 36) return null;
  const i = (80 + lower.y) * WIDTH + 80 + x,
    j = i + step;
  const strong =
    Math.min(upper.score, lower.score) > 0.03 &&
    ceilingDepth(a, i) > 0.01 &&
    Math.max(
      ceilingDepth(b, j),
      ceilingDepth(b, j - WIDTH),
      ceilingDepth(b, j + WIDTH)
    ) > 0.01;
  return { x, top: upper.y, bottom: lower.y, strong };
}

function taperedBand(run: CeilingColumn[]) {
  const n = run.length;
  if (n < 24 || 4 * n < 3 * (sampleAt(run, n - 1).x - sampleAt(run, 0).x + 1))
    return false;
  if (
    run.filter((c) => c.strong).length * 3 < 2 * n ||
    !run.some((c) => c.x * c.x + c.bottom * c.bottom < 30 * 30)
  )
    return false;
  // Ignore isolated extrema. A moulding typically has a fixed width or
  // straight edges, even when the camera is tilted.
  const widths = run.map((c) => c.bottom - c.top).sort((a, b) => a - b);
  if (sampleAt(widths, n - 4) - sampleAt(widths, 3) < 4) return false;
  const mx = run.reduce((s, c) => s + c.x, 0) / n;
  const my = run.reduce((s, c) => s + c.bottom, 0) / n;
  let xx = 0,
    xy = 0,
    yy = 0;
  for (const c of run) {
    const x = c.x - mx,
      y = c.bottom - my;
    xx += x * x;
    xy += x * y;
    yy += y * y;
  }
  // Require more than half a pixel RMS departure from a fitted line.
  return yy - (xy * xy) / xx > 0.25 * n;
}

export function ceilingOutline(a: Uint8Array, b: Uint8Array, step: number) {
  let run: CeilingColumn[] = [];
  for (let x = -58; x <= 58; x++) {
    const c = ceilingColumn(a, b, step, x);
    if (!c) continue;
    const prev = run[run.length - 1];
    if (prev) {
      const gap = x - prev.x;
      const movement = Math.max(
        Math.abs(c.top - prev.top),
        Math.abs(c.bottom - prev.bottom)
      );
      if (gap > 3 || movement > gap + 2) {
        if (taperedBand(run)) return true;
        run = [];
      }
    }
    run.push(c);
  }
  return taperedBand(run);
}
