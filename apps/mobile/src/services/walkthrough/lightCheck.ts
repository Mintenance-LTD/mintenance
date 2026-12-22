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
    'The lighting pattern looks the same. Keep the camera still and move a lamp to one side. Changing exposure alone won’t show whether a shadow moves.',
  ],
  centre: [
    'Centre a dark patch',
    'Keep the mark within the circle and include a lighter area around it.',
  ],
  possibleShadow: [
    'Possible cast shadow',
    'The patch looks lighter relative to the wall in one view. Check for any faint mark underneath.',
  ],
  mixed: [
    'Light changed, a mark remains',
    'The patch looks lighter relative to the wall in one view. A shadow may overlap a surface mark. Check the remaining outline.',
  ],
  persistent: [
    'The mark stayed visible',
    'The mark is visible under both lights. Check for staining, surface finish or moisture.',
  ],
  uncertain: [
    'Inconclusive comparison',
    'Use another light direction and repeat. Inspect the area directly if it remains unclear.',
  ],
};
