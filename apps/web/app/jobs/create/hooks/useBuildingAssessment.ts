'use client';

import type { ObservationAssessment } from '@/lib/services/building-surveyor/observation-assessment';
import { useState, useCallback } from 'react';
import { logger } from '@mintenance/shared';
import { z } from 'zod';
import { getCsrfHeaders } from '@/lib/csrf-client';
import { clientErrorMessage } from '@/lib/errors/client-message';

// Validate the fields rendered by the form before accepting an API response.
// Retain additional evidence and identifiers for the existing submission flow.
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
const safetySchema = z.union([
  z
    .looseObject({
      hazards: z.array(z.looseObject({ description: z.string() })),
      hasCriticalHazards: z.boolean(),
      overallSafetyScore: z.number(),
    })
    .transform((value) => ({
      ...value,
      hasSafetyHazards: value.hasCriticalHazards || value.hazards.length > 0,
      criticalFlags:
        value.hazards.length > 0
          ? value.hazards.map((hazard) => hazard.description)
          : value.hasCriticalHazards
            ? ['Critical hazards reported; professional review required.']
            : [],
    })),
  z.looseObject({
    hasSafetyHazards: z.boolean(),
    overallSafetyScore: z.number(),
    criticalFlags: z.array(z.string()),
  }),
]);
const complianceSchema = z.union([
  z
    .looseObject({
      complianceScore: z.number(),
      complianceIssues: z.array(z.looseObject({ issue: z.string() })),
    })
    .transform((value) => ({
      ...value,
      flags: value.complianceIssues.map((issue) => issue.issue),
    })),
  z.looseObject({ complianceScore: z.number(), flags: z.array(z.string()) }),
]);
const assessmentSchema = z.looseObject({
  damageAssessment: z.looseObject({
    damageType: z.string(),
    severity: z.string(),
    confidence: z.number(),
    description: z.string(),
  }),
  safetyHazards: safetySchema,
  urgency: z.looseObject({ urgency: z.string(), reasoning: z.string() }),
  estimatedCost: z
    .looseObject({
      min: z.number(),
      max: z.number(),
      confidence: z.number(),
    })
    .optional(),
  compliance: complianceSchema.optional(),
  decisionResult: z
    .looseObject({
      decision: z.enum(['automate', 'escalate']),
      reason: z.string().default(''),
      safetyUcb: z.number().optional(),
      rewardUcb: z.number().optional(),
    })
    .optional(),
});
type BuildingAssessmentResult = z.infer<typeof assessmentSchema>;
const invalidAssessmentMessage =
  'Photo analysis returned an incomplete result. Try again or continue with a written description.';

interface UseBuildingAssessmentOptions {
  onError?: (error: string) => void;
}

interface UseBuildingAssessmentReturn {
  observation: ObservationAssessment | null;
  assessedKey: string;
  assessment: BuildingAssessmentResult | null;
  isAssessing: boolean;
  assessmentError: string | null;
  assessBuilding: (
    imageUrls: string[],
    context?: {
      location?: string;
      propertyType?: string;
      ageOfProperty?: number;
    }
  ) => Promise<BuildingAssessmentResult | null>;
  clearAssessment: () => void;
}

/**
 * Hook for AI-powered building damage assessment
 * Uses the Building Surveyor Service to analyze uploaded images
 */
export function useBuildingAssessment({
  onError,
}: UseBuildingAssessmentOptions = {}): UseBuildingAssessmentReturn {
  const [assessment, setAssessment] = useState<BuildingAssessmentResult | null>(
    null
  );
  const [observation, setObservation] = useState<ObservationAssessment | null>(
    null
  );
  const [assessedKey, setAssessedKey] = useState('');
  const [isAssessing, setIsAssessing] = useState(false);
  const [assessmentError, setAssessmentError] = useState<string | null>(null);

  const assessBuilding = useCallback(
    async (
      imageUrls: string[],
      context?: {
        location?: string;
        propertyType?: string;
        ageOfProperty?: number;
      }
    ): Promise<BuildingAssessmentResult | null> => {
      if (!imageUrls || imageUrls.length === 0) {
        const error = 'No images provided for assessment';
        setAssessmentError(error);
        if (onError) onError(error);
        return null;
      }

      setAssessedKey(JSON.stringify(imageUrls));
      setObservation(null);
      setIsAssessing(true);
      setAssessment(null);
      setAssessmentError(null);

      try {
        const response = await fetch('/api/building-surveyor/assess', {
          method: 'POST',
          signal: AbortSignal.timeout(300_000),
          headers: {
            'Content-Type': 'application/json',
            ...(await getCsrfHeaders()),
          },
          body: JSON.stringify({
            analysisConsent: 'quick-photos-v1',
            imageUrls: imageUrls.slice(0, 4),
            context: context
              ? {
                  propertyType:
                    context.propertyType === 'industrial' ||
                    context.propertyType === 'commercial'
                      ? context.propertyType
                      : 'residential',
                  ageOfProperty: context.ageOfProperty,
                }
              : undefined,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          if (response.status === 422 && errorData?.requiresRecapture)
            throw new Error(
              'More evidence is needed. Add a clear overview and a close-up.'
            );
          if (
            response.status === 503 &&
            errorData?.code === 'PHOTO_CHECK_DISABLED'
          )
            throw new Error(
              'Photo analysis is not enabled. Your photos are still selected. Continue with a written description.'
            );
          if (response.status >= 500)
            throw new Error(
              'Photo checks are temporarily unavailable. Your photos are still selected. Try again later.'
            );
          const errorMessage = clientErrorMessage(
            errorData,
            response.status === 401
              ? 'Please sign in again to analyse your photos.'
              : response.status === 429
                ? 'Photo analysis is busy. Please try again shortly.'
                : 'We could not analyse this photo. Try a clearer image or continue with a written description.'
          );
          throw new Error(errorMessage);
        }

        const data: unknown = await response.json().catch(() => {
          throw new Error(invalidAssessmentMessage);
        });
        if (
          data &&
          typeof data === 'object' &&
          'protocol' in data &&
          data.protocol === 'observation-only-v1'
        ) {
          const observed = data as ObservationAssessment;
          if (
            !observationResultSchema.safeParse(data).success ||
            observed.visualEvidence.photos.some(
              (p) => p.photoIndex >= imageUrls.length
            )
          )
            throw new Error(invalidAssessmentMessage);
          setObservation(observed);
          return null;
        }
        if (
          data &&
          typeof data === 'object' &&
          (('evidenceSufficient' in data &&
            data.evidenceSufficient === false) ||
            ('outcome' in data && data.outcome === 'insufficient_evidence'))
        )
          throw new Error(
            'More evidence is needed. Add a clear overview and a close-up.'
          );
        const parsed = assessmentSchema.safeParse(data);
        if (!parsed.success) throw new Error(invalidAssessmentMessage);
        if (
          parsed.data.needsOnsiteInspection === true ||
          /^(general[ _-]damage|unknown|unclassified)$/i.test(
            parsed.data.damageAssessment.damageType.trim()
          )
        ) {
          const warnings = parsed.data.safetyHazards.criticalFlags.join(' ');
          throw new Error(
            [
              'An on-site inspection is recommended. Describe what you can see and ask a contractor to inspect it.',
              warnings && 'Possible safety concerns. ' + warnings,
            ]
              .filter(Boolean)
              .join(' ')
          );
        }
        setAssessment(parsed.data);
        return parsed.data;
      } catch (error) {
        logger.error('Error assessing building damage', error, {
          service: 'building-assessment',
        });

        const errorMessage =
          error instanceof Error && error.name === 'TimeoutError'
            ? 'The check timed out. Please try again or continue without it.'
            : error instanceof Error
              ? error.message
              : 'Failed to analyse building damage. Please try again.';

        setAssessmentError(errorMessage);
        if (onError) onError(errorMessage);
        return null;
      } finally {
        setIsAssessing(false);
      }
    },
    [onError]
  );

  const clearAssessment = useCallback(() => {
    setObservation(null);
    setAssessedKey('');
    setAssessment(null);
    setAssessmentError(null);
  }, []);

  return {
    assessment,
    observation,
    assessedKey,
    isAssessing,
    assessmentError,
    assessBuilding,
    clearAssessment,
  };
}
