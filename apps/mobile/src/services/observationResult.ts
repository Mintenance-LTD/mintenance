import { z } from 'zod';
const observationResultSchema = z.looseObject({
  protocol: z.literal('observation-only-v1'),
  assessmentId: z.string().min(1),
  visualEvidence: z.looseObject({
    photos: z
      .array(
        z.looseObject({
          photoIndex: z.number().int().nonnegative(),
          observation: z
            .looseObject({
              outcome: z.enum([
                'visible_defect',
                'no_visible_defect',
                'insufficient_evidence',
              ]),
              observations: z.array(
                z.looseObject({ description: z.string().trim().min(1) })
              ),
              limitations: z.array(z.string()),
            })
            .refine(
              (v) =>
                (v.outcome === 'visible_defect') === v.observations.length > 0
            ),
        })
      )
      .min(1),
  }),
});

export interface ObservationResult {
  protocol: 'observation-only-v1';
  assessmentId: string;
  visualEvidence: {
    photos: {
      photoIndex: number;
      observation: {
        outcome: string;
        observations: { description: string }[];
        limitations: string[];
      };
    }[];
  };
}

export function isObservationResult(
  value: unknown
): value is ObservationResult {
  return observationResultSchema.safeParse(value).success;
}
