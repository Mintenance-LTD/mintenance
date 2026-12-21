import type { LightFailure } from '@mintenance/shared/wall-scan/lightFeatures';

export type Outcome =
  LightFailure | 'possibleShadow' | 'mixed' | 'persistent' | 'uncertain';

export const explanations: Record<Outcome, [string, string]> = {
  exposure: [
    'Improve the lighting',
    'Part of the target is too dark or washed out. Try softer light and take both views again.',
  ],
  align: [
    'Match the wall detail',
    'Line up two fixed details with the first photo. Keep the same zoom and angle. Move the light instead of the phone.',
  ],
  uneven: [
    'Spread the light more evenly',
    'Move the lamp farther from the wall or soften the beam. Keep the phone still and retry the second view.',
  ],
  unchanged: [
    'Change the light direction',
    'The lighting looks too similar. Move a lamp to the side or try the phone light for view two.',
  ],
  centre: [
    'Centre a dark patch',
    'Keep the mark within the circle and include a lighter area around it.',
  ],
  possibleShadow: [
    'Possible cast shadow',
    'The centre brightened more than its surroundings. Check for any stain underneath.',
  ],
  mixed: [
    'Light changed, a mark remains',
    'The centre brightened but still looks dark. A shadow and a surface mark can overlap. Check the remaining mark.',
  ],
  persistent: [
    'The mark stayed visible',
    'The centre stayed dark as the lighting changed. Check for staining, surface finish or moisture.',
  ],
  uncertain: [
    'Inconclusive comparison',
    'Use another light direction and repeat. Inspect the area directly if it remains unclear.',
  ],
};
