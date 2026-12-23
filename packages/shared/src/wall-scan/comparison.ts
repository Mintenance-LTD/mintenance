import { weakChange } from './weakChange';
import { partialLift } from './partialLift';
import { texturedGuide } from './texturedGuide';
import { recoverMovement } from './recoverMovement';
import { smoothFalloff } from './lowContrast';
import { broadLift, radialContrast } from './ringLighting';
import { splitResponse } from './adaptiveLighting';
import { localCorrection } from './localCorrection';
import { backgroundChange, texturedLighting } from './texturedLighting';
import { cornerShadow } from './cornerShadow';
import { decide, lightModel } from './decision';
import { dimmerSecond, uniformGain } from './brightness';
import { retainedEdges } from './retainedEdges';
import { flaredOutline, pairedRims, sharedOutline } from './faintOutline';
import { cropPreview, wallCrop, type WallCrop } from './autoCrop';
import {
  insufficientLight,
  lightFeatures,
  type LightSample,
} from './lightFeatures';
import {
  sampleAt,
  WIDTH,
  contrastOf,
  localLightCheck,
  medianOf,
} from './lightingSupport';

function level(frame: Uint8Array, i: number, radius: number) {
  let sum = 0;
  for (let y = -radius; y <= radius; y++)
    for (let x = -radius; x <= radius; x++)
      sum += sampleAt(frame, i + WIDTH * y + x);
  return sum / (2 * radius + 1) ** 2;
}

// Look for an outward step in log luminance. Subtracting the slope over
// three times the distance cancels a gradual lighting gradient.
function outwardEdge(frame: Uint8Array, i: number, d: number, radius: number) {
  const near = contrastOf(
    level(frame, i + d, radius),
    level(frame, i - d, radius)
  );
  if (near <= 0.03) return false;
  const broad = contrastOf(
    level(frame, i + 3 * d, radius),
    level(frame, i - 3 * d, radius)
  );
  return near - broad / 3 > 0.03;
}

function contourSupport(
  a: Uint8Array,
  b: Uint8Array,
  step: number,
  radius: number
) {
  const sectors = new Array<number>(12).fill(0);
  let probes = 0,
    first = 0,
    second = 0,
    both = 0;
  // Search around the guide, stopping just beyond the 30px target ring.
  for (let y = -32; y <= 32; y += 2)
    for (let x = -32; x <= 32; x += 2) {
      const r = Math.hypot(x, y);
      if (r < 10 || r > 32) continue;
      const i = (80 + y) * WIDTH + 80 + x;
      const d = Math.round((3 * x) / r) + WIDTH * Math.round((3 * y) / r);
      const before = outwardEdge(a, i, d, radius);
      const after = outwardEdge(b, i + step, d, radius);
      probes++;
      if (before) first++;
      if (after) second++;
      if (!before || !after) continue;
      both++;
      const k = (Math.round((6 * Math.atan2(y, x)) / Math.PI) + 12) % 12;
      sectors[k] = sampleAt(sectors, k) + 1;
    }
  // A single seam cannot establish a contour. Require repeated support
  // around at least half the guide and agreement on most remaining edges.
  return {
    retained:
      sectors.filter((n) => n >= 3).length >= 6 && 3 * both >= 2 * second,
    faded:
      first > probes * 0.01 && second < probes * 0.01 && second * 3 < first,
  };
}

function targetLevels(frame: Uint8Array, step: number) {
  const full: number[] = [],
    inner: number[] = [];
  for (let y = -12; y <= 12; y += 2)
    for (let x = -12; x <= 12; x += 2) {
      const radius = x * x + y * y;
      if (radius >= 14 * 14) continue;
      const v = sampleAt(frame, (80 + y) * WIDTH + 80 + x + step);
      full.push(v);
      if (radius < 10 * 10) inner.push(v);
    }
  const target = medianOf(full);
  return { target, innerContrast: contrastOf(target, medianOf(inner)) };
}

type Comparison = {
  a: Uint8Array;
  b: Uint8Array;
  sample: LightSample;
  status: ReturnType<typeof decide>;
  crop?: WallCrop;
  faintRim?: true;
};

function inspectView(
  a: Uint8Array,
  b: Uint8Array,
  sample: LightSample
): Comparison {
  if (!('reason' in sample) && sample.reversed) [a, b] = [b, a];
  return { a, b, sample, status: classifyRegistered(a, b, sample) };
}

function definite({ status }: Comparison) {
  return status === 'stable' || status === 'mixed' || status === 'changed';
}

// When auto-exposure and local lighting move in opposite directions,
// neither photo is a reliable reference by itself. Require evidence from
// the registered wall before using a result found in just one direction.
function corroborated(view: Comparison, other: Comparison) {
  const { a, b, sample, status } = view;
  if ('reason' in sample) return false;
  const { dx, dy, gain, relief, remaining, features } = sample;
  const step = dy * WIDTH + dx;
  const inverse = other.sample;
  if (!('reason' in inverse)) {
    const sign = view.a === other.a ? -1 : 1;
    const deltaX = dx + sign * inverse.dx,
      deltaY = dy + sign * inverse.dy;
    if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) > 1) {
      // Two peaks can straddle one integer position along a sill. The
      // same edges must survive at that midpoint and at the original
      // registration. Never extend the search beyond either estimate.
      if (
        Math.abs(deltaX) + Math.abs(deltaY) !== 2 ||
        sign !== 1 ||
        status !== 'mixed' ||
        inverse.relief >= -0.2 ||
        sampleAt(inverse.features, 4) >= -0.18 ||
        !residualMark(a, b, sample)
      )
        return false;
      const middle = step - (deltaX + WIDTH * deltaY) / 2;
      return (
        retainedEdges(a, b, middle) &&
        contourSupport(a, b, middle, 1).retained &&
        contourSupport(a, b, middle, 3).retained
      );
    }
  }
  if (sample.spatial || sample.faint) return true;
  const local = localLightCheck(
    a,
    b,
    step,
    targetLevels(a, 0).target,
    targetLevels(b, step).target,
    gain + relief
  );
  const drop = sampleAt(features, 4);
  if (status === 'stable') {
    // On a textured wall the registered inner disk is an independent
    // measurement. A strong, steady patch can outlast a shifted guide
    // or a poorly lit background in the opposite view.
    if (
      sample.crossCheck === 'stable' &&
      Math.abs(relief) < 0.12 &&
      remaining > 0.18 &&
      2 * Math.abs(drop) < remaining &&
      (other.status === 'centre' ||
        other.status === 'uneven' ||
        (other.status === 'uncertain' &&
          !('reason' in inverse) &&
          inverse.crossCheck !== 'uncertain' &&
          inverse.remaining < 0.1 &&
          relief * drop >= 0 &&
          contourSupport(a, b, step, 3).retained))
    )
      return true;
    if (Math.abs(drop) >= 0.12) return false;
    // A thin taper can surround an interior as light as the wall. Keep
    // this independent shape evidence separate from the texture check.
    if (
      sampleAt(features, 7) <= 0.06 &&
      sampleAt(features, 8) <= 0.19 &&
      (sharedOutline(a, b, step) || pairedRims(a, b, step))
    )
      return true;
    if (
      !('reason' in inverse) &&
      (inverse.crossCheck === 'uncertain' ||
        Math.abs(sampleAt(inverse.features, 4)) >= 0.12)
    )
      return false;
    if (
      !('reason' in inverse) &&
      view.a !== other.a &&
      verifyInverse(b, a, inverse, sample) === 'stable'
    )
      return true;
    return (
      !!local &&
      Math.min(local.before, local.after) > 0.05 &&
      Math.abs(local.before - local.after) < 0.12 &&
      Math.abs(local.relief) < 0.12 &&
      (sample.crossCheck === 'stable' ||
        (contourSupport(a, b, step, 1).retained &&
          contourSupport(a, b, step, 3).retained))
    );
  }
  if (relief <= 0.05 || drop <= 0.05) return false;
  if (status === 'changed')
    return (
      // A centre that clears against a dimming background can be
      // verified by the inner disk or by the surrounding ring.
      (gain < 0 &&
        remaining < 0.1 &&
        relief > 0.15 &&
        drop > 0.15 &&
        (sample.crossCheck === 'changed' ||
          (sampleAt(features, 2) > 0.12 &&
            sampleAt(features, 5) >= 0.6 &&
            sampleAt(features, 6) >= 0.6))) ||
      cornerShadow(a, b, step) ||
      (!!local &&
        local.after < 0.1 &&
        local.before - local.after > 0.05 &&
        local.relief > 0.05)
    );
  // A deepening centre with no exposure change is ambiguous. Require the
  // residual mark and the surrounding wall to support distinct changes.
  if (status !== 'mixed' || relief <= 0.15 || drop <= 0.12) return false;
  return (
    sharedOutline(a, b, step) ||
    pairedRims(a, b, step) ||
    (sampleAt(features, 7) <= 0.06 &&
      sampleAt(features, 8) <= 0.19 &&
      remaining > 0 &&
      localCorrection(a, b, step, 'mixed')) ||
    (remaining > 0.14 &&
      contourSupport(a, b, step, 1).retained &&
      (Math.abs(gain) > 0.05 ||
        (Math.min(relief, drop) > 2 * remaining &&
          contourSupport(a, b, step, 2).retained) ||
        (local &&
          local.relief > 0.1 &&
          local.after < (2 * local.before) / 3 &&
          remaining < 0.3)))
  );
}

function compareViews(
  first: Uint8Array,
  second: Uint8Array
): Comparison & { conflict?: true } {
  const reversed = dimmerSecond(first, second);
  const preferred = reversed || dimmerSecond(second, first);
  const a = reversed ? second : first;
  const b = reversed ? first : second;
  const primary = inspectView(a, b, lightFeatures(a, b));
  // If global brightness and the guide both identify the same reference,
  // the reference is independent of capture order.
  if (
    preferred &&
    (definite(primary) ||
      primary.status === 'exposure' ||
      primary.status === 'unchanged')
  )
    return primary;
  const inverse = inspectView(b, a, lightFeatures(b, a));
  if (preferred) {
    if (primary.status === 'centre' && !('reason' in inverse.sample))
      return inverse;
    if (
      primary.status === 'uncertain' &&
      !('reason' in primary.sample) &&
      !('reason' in inverse.sample)
    ) {
      const status = verifyInverse(
        primary.a,
        primary.b,
        primary.sample,
        inverse.sample
      );
      return { ...primary, status };
    }
    if (
      (primary.status === 'uneven' || primary.status === 'align') &&
      !('reason' in inverse.sample)
    ) {
      const { dx, dy, remaining, features, spatial } = inverse.sample;
      if (
        primary.status === 'uneven'
          ? spatial === 'stable'
          : sampleAt(features, 7) <= 0.06 &&
            sampleAt(features, 8) <= 0.19 &&
            remaining > 0 &&
            pairedRims(inverse.a, inverse.b, dy * WIDTH + dx)
      )
        return inverse;
    }
    return primary;
  }
  if (primary.status === inverse.status) return primary;
  for (const failure of ['exposure', 'unchanged'] as const) {
    if (primary.status === failure) return primary;
    if (inverse.status === failure) return inverse;
  }
  if (definite(primary) && definite(inverse))
    return { ...primary, status: 'uncertain' as const, conflict: true };
  if (definite(primary) || definite(inverse)) {
    const view = definite(primary) ? primary : inverse,
      other = view === primary ? inverse : primary;
    return corroborated(view, other) ? view : other;
  }
  // Stable priority for feedback even if neither direction yields a label.
  for (const failure of ['uncertain', 'align', 'uneven', 'centre'] as const) {
    if (primary.status === failure) return primary;
    if (inverse.status === failure) return inverse;
  }
  return primary;
}

// A global tone curve can also have a few grey levels of sensor noise.
// At each input level, intersect all intervals of plausible outputs. Walk
// the levels in order, taking the smallest feasible non-decreasing value.
// If even one interval is missed, the global curve cannot explain the pair.
function sameExposurePattern(a: Uint8Array, b: Uint8Array, step: number) {
  const low = new Int16Array(256);
  const high = new Int16Array(256).fill(255);
  const tolerance = 3;
  for (let y = 10; y < 150; y++)
    for (let x = 10; x < 150; x++) {
      const i = y * WIDTH + x;
      const p = a[i],
        q = b[i + step];
      if (p === undefined || q === undefined) return false;
      const lower = Math.max(low[p] ?? 0, q - tolerance);
      const upper = Math.min(high[p] ?? 255, q + tolerance);
      if (lower > upper) return false;
      low[p] = lower;
      high[p] = upper;
    }
  let last = 0;
  for (let p = 0; p < 256; p++) {
    last = Math.max(last, low[p] ?? 0);
    if (last > (high[p] ?? 255)) return false;
  }
  return true;
}

// A tone curve can change contrast while preserving the light direction.
// For each observation allow for sensor noise and quantisation in BOTH
// images. Intersect the feasible exponents in q/255 = (p/255)^gamma.
// The bounds use -log so black and white have one-sided intervals.
const opticalDepth = Array.from({ length: 256 }, (_, i) => -Math.log(i / 255));
function sameToneWithNoise(a: Uint8Array, b: Uint8Array, step: number) {
  const tolerance = 6;
  let lower = 0.4,
    upper = 2.5;
  for (let y = 10; y < 150; y++)
    for (let x = 10; x < 150; x++) {
      const i = y * WIDTH + x;
      const p = sampleAt(a, i),
        q = sampleAt(b, i + step);
      if (q < 255 - tolerance && p > tolerance)
        lower = Math.max(
          lower,
          sampleAt(opticalDepth, q + tolerance) /
            sampleAt(opticalDepth, p - tolerance)
        );
      if (p < 255 - tolerance && q > tolerance)
        upper = Math.min(
          upper,
          sampleAt(opticalDepth, q - tolerance) /
            sampleAt(opticalDepth, p + tolerance)
        );
      if (lower > upper) return false;
    }
  // Independent noise averages out, but a real change of light persists
  // across neighbouring pixels. Check the same power law on 10x10 blocks
  // in log space. Allow a grey level per frame after averaging, and ignore
  // isolated outliers and blocks near clipping. Use both frames symmetrically.
  const lows: number[] = [];
  const highs: number[] = [];
  for (let y = 10; y < 150; y += 10)
    for (let x = 10; x < 150; x += 10) {
      let aMin = 0,
        aMax = 0,
        bMin = 0,
        bMax = 0;
      let valid = true;
      for (let v = y; valid && v < y + 10; v++)
        for (let i = v * WIDTH + x; i < v * WIDTH + x + 10; i++) {
          const p = sampleAt(a, i),
            q = sampleAt(b, i + step);
          if (Math.min(p, q) < 16 || Math.max(p, q) > 240) {
            valid = false;
            break;
          }
          aMin += sampleAt(opticalDepth, p + 1);
          aMax += sampleAt(opticalDepth, p - 1);
          bMin += sampleAt(opticalDepth, q + 1);
          bMax += sampleAt(opticalDepth, q - 1);
        }
      if (valid) {
        lows.push(bMin / aMax);
        highs.push(bMax / aMin);
      }
    }
  if (lows.length < 4) return true;
  lows.sort((u, v) => v - u);
  highs.sort((u, v) => u - v);
  return sampleAt(lows, 1) <= sampleAt(highs, 1);
}

// Reuse only an already registered inconclusive reading. Keep conflicts
// and all capture failures out of this fallback.
function checkBroadLift(view: Comparison): Comparison {
  if (view.status !== 'uncertain' || 'reason' in view.sample) return view;
  const { a, b } = view;
  const { dx, dy } = view.sample;
  const step = dy * WIDTH + dx;
  if (
    !backgroundChange(a, b, step, true) ||
    !backgroundChange(b, a, -step, true)
  )
    return view;
  const forward = broadLift(a, b, dx, dy);
  const reverse = broadLift(b, a, -dx, -dy);
  if (forward && reverse) return view;
  const result = forward ?? reverse;
  if (!result) return view;
  if (
    result.status === 'mixed' &&
    (!contourSupport(result.a, result.b, forward ? step : -step, 1).retained ||
      !contourSupport(result.a, result.b, forward ? step : -step, 3).retained)
  )
    return view;
  return result;
}

function compareFullFrame(
  first: Uint8Array,
  second: Uint8Array,
  cropped = false
): Comparison {
  const primary = compareViews(first, second);
  // A second registration may resolve weak or uneven illumination. Never
  // override clipped frames or a disagreement between two definite calls.
  if (primary.status === 'exposure' || 'conflict' in primary) return primary;
  const view = definite(primary)
    ? primary
    : (texturedLighting(first, second) ?? checkBroadLift(primary));
  // Only inspect a registered, inconclusive full view. Do this before
  // confirmReading so it cannot override any of the final safety checks.
  if (!cropped && view.status === 'uncertain') {
    const lift = partialLift(view.a, view.b, view.sample);
    if (lift) {
      const checked = confirmReading(lift);
      if (definite(checked)) return checked;
    }
  }
  return confirmReading(view);
}

function confirmReading(view: Comparison): Comparison {
  if (definite(view) && !('reason' in view.sample)) {
    const { dx, dy } = view.sample;
    const step = dy * WIDTH + dx;
    if (
      sameExposurePattern(view.a, view.b, 0) ||
      sameExposurePattern(view.b, view.a, 0) ||
      (step !== 0 &&
        (sameToneWithNoise(view.a, view.b, step) ||
          sameExposurePattern(view.a, view.b, step) ||
          sameExposurePattern(view.b, view.a, -step))) ||
      (view.status === 'stable' &&
        (uniformGain(view.a, view.b, step) ||
          (step !== 0 && uniformGain(view.b, view.a, -step))))
    )
      return {
        a: view.a,
        b: view.b,
        sample: { reason: 'unchanged' },
        status: 'unchanged',
      };
    if (
      view.status === 'changed' &&
      view.sample.relief > 0.15 &&
      view.sample.remaining > 0 &&
      flaredOutline(view.a, view.b, step)
    )
      return { ...view, status: 'mixed', faintRim: true };
    // A nearby lamp can raise the patch to the brightness of the
    // distant wall while leaving a closed rim against the nearby paint.
    if (
      view.status === 'changed' &&
      view.sample.relief > 0.25 &&
      radialContrast(view.a, view.b, step) === 'mixed'
    )
      return { ...view, status: 'mixed' };
    if (
      view.status === 'stable' &&
      (((view.sample.features[8] ?? 0) > 0.35 &&
        smoothFalloff(view.a, view.b, step)) ||
        splitResponse(view.a, view.b, dx, dy) ||
        splitResponse(view.b, view.a, -dx, -dy))
    )
      return { ...view, status: 'uncertain' };
  }
  return view;
}

// Try one shared crop only on a capture prompt. Never replace a definite
// reading, an unresolved conflict or an exposure failure with a crop.
function compareWithCrop(first: Uint8Array, second: Uint8Array): Comparison {
  const original = compareFullFrame(first, second);
  const { status } = original;
  if (
    status !== 'uneven' &&
    status !== 'align' &&
    status !== 'centre' &&
    status !== 'unchanged'
  )
    return original;
  if (insufficientLight(first) || insufficientLight(second)) return original;
  const proposed = wallCrop(first, second, status);
  if (!proposed) return original;
  const { dx, dy, crop } = proposed;
  const step = Math.trunc(dy) * WIDTH + Math.trunc(dx);
  if (
    !backgroundChange(first, second, step, true) ||
    !backgroundChange(second, first, -step, true)
  )
    return original;
  const a = cropPreview(first, crop),
    b = cropPreview(second, crop);
  if (insufficientLight(a) || insufficientLight(b)) return original;
  const local = compareFullFrame(a, b, true);
  if (!definite(local) || 'reason' in local.sample) return original;
  if (
    (status === 'unchanged' && local.status !== 'stable') ||
    ((status === 'align' || status === 'centre') && local.status !== 'changed')
  )
    return original;
  // The new measurement must agree with camera motion on the full wall.
  // Report offsets in source coordinates, preserving original frame identity.
  const sign = local.a === a ? 1 : -1;
  const scale = crop.size / WIDTH;
  if (
    Math.max(
      Math.abs(dx - sign * local.sample.dx * scale),
      Math.abs(dy - sign * local.sample.dy * scale)
    ) > 1
  )
    return original;
  return {
    ...local,
    crop,
    a: sign === 1 ? first : second,
    b: sign === 1 ? second : first,
    sample: {
      ...local.sample,
      dx: Math.round(local.sample.dx * scale),
      dy: Math.round(local.sample.dy * scale),
    },
  };
}

export function orderedLighting(
  first: Uint8Array,
  second: Uint8Array
): Comparison {
  // Test the untouched frame before a crop can remove evidence of a
  // global edit. Recheck at the measured offset in confirmReading.
  if (
    first.length === WIDTH * WIDTH &&
    second.length === first.length &&
    sameToneWithNoise(first, second, 0) &&
    !insufficientLight(first) &&
    !insufficientLight(second)
  )
    return {
      a: first,
      b: second,
      sample: { reason: 'unchanged' },
      status: 'unchanged',
    };
  const original = compareWithCrop(first, second);
  const { status } = original;
  if (
    status !== 'align' &&
    status !== 'centre' &&
    status !== 'uneven' &&
    status !== 'unchanged'
  )
    return original;
  if (insufficientLight(first) || insufficientLight(second)) return original;
  if (
    status === 'unchanged' &&
    (sameExposurePattern(first, second, 0) ||
      sameExposurePattern(second, first, 0))
  )
    return original;
  // Leave the original framing, conflicts and exposure rejections alone.
  // Only a failed capture can reach this point. Recheck any new reading
  // under the same exposure and spatial vetoes as a normal comparison.
  const extra =
    status === 'unchanged'
      ? weakChange(first, second)
      : ((status === 'align' ? recoverMovement(first, second) : null) ??
        texturedGuide(first, second, status === 'align'));
  if (!extra) return original;
  const checked = confirmReading(extra);
  return definite(checked) ? checked : original;
}

export function compareLighting(firstView: Uint8Array, secondView: Uint8Array) {
  return orderedLighting(firstView, secondView).status;
}

function verifyInverse(
  a: Uint8Array,
  b: Uint8Array,
  sample: Exclude<LightSample, { reason: string }>,
  inverse: Exclude<LightSample, { reason: string }>
): ReturnType<typeof decide> {
  const decision = 'uncertain' as const;
  if (inverse.reversed) return decision;
  const drift = Math.max(
    Math.abs(sample.dx + inverse.dx),
    Math.abs(sample.dy + inverse.dy)
  );
  if (drift > 1) return decision;
  if (
    sample.relief < -0.2 &&
    sampleAt(sample.features, 4) < -0.18 &&
    residualMark(b, a, inverse)
  )
    return 'mixed';
  if (drift !== 0) return decision;
  if (inverse.spatial === 'stable') return 'stable';
  // Aligned texture alone can survive a change of light. Do not let an
  // inverse contour overrule an inconclusive inner contrast measurement.
  if (sample.crossCheck === 'uncertain') return decision;
  if (
    Math.abs(sampleAt(sample.features, 4)) >= 0.12 ||
    Math.abs(sampleAt(inverse.features, 4)) >= 0.12 ||
    classifyRegistered(b, a, inverse) !== 'stable'
  )
    return decision;
  const step = sample.dy * WIDTH + sample.dx;
  if (
    (sample.crossCheck === 'stable' && sharedOutline(a, b, step)) ||
    (contourSupport(a, b, step, 1).retained &&
      contourSupport(b, a, -step, 1).retained &&
      (contourSupport(a, b, step, 3).retained ||
        contourSupport(b, a, -step, 3).retained))
  )
    return 'stable';
  return decision;
}

// For a strong change, an inner brightness check can miss the remaining
// outline. Require the unmodified model, both flanks and two edge scales.
function residualMark(
  a: Uint8Array,
  b: Uint8Array,
  sample: Exclude<LightSample, { reason: string }>
) {
  const { features, relief, dx, dy } = sample;
  const step = dy * WIDTH + dx;
  return (
    sample.crossCheck === 'uncertain' &&
    relief > 0.2 &&
    sampleAt(features, 4) > 0.18 &&
    sampleAt(features, 5) >= 0.8 &&
    sampleAt(features, 7) <= 0.09 &&
    sampleAt(features, 8) <= 0.19 &&
    decide({ ...sample, crossCheck: undefined }, lightModel) === 'mixed' &&
    retainedEdges(a, b, step) &&
    contourSupport(a, b, step, 1).retained &&
    contourSupport(a, b, step, 3).retained
  );
}

function classifyRegistered(
  a: Uint8Array,
  b: Uint8Array,
  sample: LightSample
): ReturnType<typeof decide> {
  const decision = decide(sample, lightModel);
  if ('reason' in sample) return decision;
  if (sample.spatial === 'mixed')
    return decision === 'mixed' || decision === 'changed'
      ? 'mixed'
      : 'uncertain';
  if (sample.spatial) return sample.spatial;
  // A gain change can make the more evenly lit view the dimmer one.
  // Check the opposite direction before accepting a persistent shadow.
  if (
    (decision === 'stable' || decision === 'uncertain') &&
    !sample.faint &&
    sample.relief < -0.05 &&
    sampleAt(sample.features, 4) < -0.05 &&
    sampleAt(sample.features, 7) <= 0.16 &&
    cornerShadow(b, a, -(sample.dy * WIDTH + sample.dx)) &&
    !pairedRims(b, a, -(sample.dy * WIDTH + sample.dx))
  )
    return 'changed';
  if (decision === 'stable' || decision === 'mixed') return decision;

  const { dx, dy, gain, relief, remaining, features } = sample;
  const step = dy * WIDTH + dx;
  // A faint outline may remain even if the centre brightens almost to the
  // wall level. Only the repeated boundary can support that conclusion.
  if (
    sampleAt(features, 7) <= 0.06 &&
    sampleAt(features, 8) <= 0.19 &&
    (remaining > 0 || sample.faint) &&
    (sample.faint || sharedOutline(a, b, step) || pairedRims(a, b, step))
  ) {
    if (
      decision === 'changed' ||
      (relief > 0.15 && sampleAt(features, 4) > 0.12)
    )
      return 'mixed';
    if (Math.abs(relief) < 0.15 && Math.abs(sampleAt(features, 4)) < 0.12)
      return 'stable';
  }
  if (decision !== 'uncertain') return decision;
  if (
    !sample.faint &&
    relief > 0.15 &&
    sampleAt(features, 4) > 0.12 &&
    sampleAt(features, 7) <= 0.06 &&
    sampleAt(features, 8) <= 0.19 &&
    remaining > 0 &&
    localCorrection(a, b, step, 'mixed')
  )
    return 'mixed';
  if (
    !sample.faint &&
    relief > 0.05 &&
    sampleAt(features, 4) > 0.05 &&
    sampleAt(features, 7) <= 0.16 &&
    cornerShadow(a, b, step)
  )
    return 'changed';
  if (residualMark(a, b, sample)) return 'mixed';
  if (sample.crossCheck) return decision;
  const first = targetLevels(a, 0);
  const second = targetLevels(b, step);
  const local = localLightCheck(
    a,
    b,
    step,
    first.target,
    second.target,
    gain + relief
  );
  if (!local || local.before < 0.1) return 'uncertain';

  const edges = contourSupport(a, b, step, 1);
  const farDrop = sampleAt(features, 4);
  // Check against both nearby wall and distant background. The inner disk
  // must agree with the whole guide even when a shadow crosses its rim.
  const nearDrop = local.before - local.after;
  const innerAfter = local.after + second.innerContrast;
  const innerDrop = nearDrop + first.innerContrast - second.innerContrast;
  const minDrop = Math.min(farDrop, nearDrop, innerDrop);
  if (
    edges.faded &&
    relief > 0.075 &&
    local.relief > 0.05 &&
    minDrop > 0.075 &&
    Math.max(remaining, local.after, innerAfter) < 0.1 &&
    nearDrop > local.after &&
    innerDrop > innerAfter &&
    farDrop > remaining
  )
    return 'changed';

  const residual = Math.min(remaining, local.after, innerAfter);
  if (!edges.retained || residual < 0.06) return 'uncertain';
  if (relief > 0.15 && local.relief > 0.15 && minDrop > 0.15 && residual > 0.14)
    return 'mixed';

  // Require at least half the guide's contrast against both backgrounds.
  // Allow a larger distant shift only if two thirds of that contrast remains.
  const localShift = Math.max(
    Math.abs(nearDrop),
    Math.abs(innerDrop),
    Math.abs(local.relief)
  );
  if (
    localShift < 0.12 &&
    Math.abs(nearDrop) < local.after &&
    Math.abs(farDrop) < remaining &&
    (Math.abs(farDrop) < 0.12 || 2 * Math.abs(farDrop) < remaining) &&
    // Paint grain also lines up under a soft shadow. Require edges to
    // survive 7x7 averaging as well as the initial 3x3 comparison.
    contourSupport(a, b, step, 3).retained
  )
    return 'stable';
  return 'uncertain';
}
