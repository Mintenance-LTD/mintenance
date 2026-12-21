import type { LightSample } from './lightFeatures';

export type Model = { w: number[]; bias: number; cut: number };
// Frozen scene-balanced SyncLight fit for the optional two-view comparison.
export const lightModel: Model = {
  w: [4.234441693213853, 6.61244100693837, -2.8770623948777887],
  bias: -1.1858439920289552,
  cut: 0.75,
};
export function decide(r: LightSample, model: Model) {
  if ('reason' in r) return r.reason;
  const s =
    model.bias +
    model.w[0]! * r.relief +
    model.w[1]! * r.features[4]! +
    model.w[2]! * r.remaining;
  if (!Number.isFinite(s)) throw Error('Invalid light sample');
  if (
    s > model.cut &&
    r.relief > 0.15 &&
    (!r.crossCheck || r.crossCheck === 'changed')
  )
    return r.remaining > 0.14 ? 'mixed' : 'changed';
  if (
    s < -model.cut &&
    r.remaining > 0.1 &&
    Math.abs(r.relief) < 0.15 &&
    (!r.crossCheck || r.crossCheck === 'stable')
  )
    return 'stable';
  return 'uncertain';
}
