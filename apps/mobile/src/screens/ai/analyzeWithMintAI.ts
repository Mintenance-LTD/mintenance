import { z } from 'zod';
import { currentLease } from '../../services/offline/outboxSession';
import {
  photoChecksEnabled,
  PhotoCheckDisabled,
  PhotoPreparationError,
  PhotoUploadError,
  uploadAssessmentPhotos,
} from '../../services/assessmentPhotos';
import {
  isObservationResult,
  type ObservationResult,
} from '../../services/observationResult';

import { mobileApiClient } from '../../utils/mobileApiClient';

/** UI-facing shape preserved from the original screen — keeps the render layer unchanged. */
export interface AnalysisResult {
  assessmentId?: string;
  damageType: string;
  severity?: 'early' | 'developing' | 'significant' | 'dangerous';
  estimatedCostMin?: number;
  estimatedCostMax?: number;
  recommendedActions: string[];
  category: string;
  warnings?: string[];
  urgent?: boolean;
  /** 0-100 percentage (not 0-1). */
  confidence?: number;
  /** RICS condition rating: 1 routine, 2 repair needed, 3 serious/urgent. */
  ricsConditionRating?: 1 | 2 | 3;
  probableCause?: string;
  /** Abstention: photos insufficient for a reliable diagnosis. */
  needsOnsiteInspection?: boolean;
  onsiteInspectionReason?: string;
}

// Validate the fields consumed by the native renderer. A malformed response
// should leave the photo selected instead of rendering an object as text.
const buildingAssessment = z
  .object({
    assessmentId: z.string().min(1),
    outcome: z.string(),
    decisionResult: z.object({ decision: z.string().optional() }),
    diagnosisStatus: z.string(),
    urgency: z.object({ urgency: z.string().optional() }),
    captureWarnings: z.array(z.unknown()),
    evidenceSufficient: z.boolean(),
    safetyHazards: z
      .object({
        hasCriticalHazards: z.boolean(),
        criticalFlags: z.array(z.string()),
        hazards: z.array(
          z.object({
            description: z.string(),
            severity: z.string().optional(),
            urgency: z.string().optional(),
          })
        ),
      })
      .partial(),
    damageAssessment: z
      .object({
        damageType: z.string(),
        severity: z.enum(['early', 'developing', 'significant', 'dangerous']),
        confidence: z.number(),
        description: z.string(),
      })
      .partial(),
    contractorAdvice: z
      .object({
        recommendedTrades: z.array(z.string()),
        repairNeeded: z.array(z.string()),
        estimatedCost: z
          .object({ min: z.number(), max: z.number(), recommended: z.number() })
          .partial(),
      })
      .partial(),
    homeownerExplanation: z
      .object({
        whatIsIt: z.string(),
        whyItHappened: z.string(),
        whatToDo: z.string(),
      })
      .partial(),
    ricsConditionRating: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    probableCause: z.string(),
    needsOnsiteInspection: z.boolean(),
    onsiteInspectionReason: z.string(),
  })
  .partial();
type BuildingAssessmentResponse = z.infer<typeof buildingAssessment>;

export function toAnalysisResult(
  mintResp: BuildingAssessmentResponse
): AnalysisResult {
  const damage = mintResp.damageAssessment;
  const damageType = damage?.damageType?.trim() || 'Unclassified';
  const generic = /^(general[ _-]damage|unknown|unclassified)$/i.test(
    damageType
  );
  const urgent =
    mintResp.safetyHazards?.hasCriticalHazards === true ||
    damage?.severity === 'dangerous' ||
    ['urgent', 'immediate'].includes(mintResp.urgency?.urgency ?? '') ||
    mintResp.safetyHazards?.hazards?.some(
      (h) =>
        ['high', 'critical'].includes(h.severity ?? '') ||
        ['urgent', 'immediate'].includes(h.urgency ?? '')
    ) === true;
  const review =
    urgent ||
    mintResp.decisionResult?.decision === 'escalate' ||
    mintResp.diagnosisStatus === 'not_established' ||
    !!mintResp.captureWarnings?.length;
  const unsure = mintResp.needsOnsiteInspection === true || generic || review;
  const confidence = damage?.confidence;
  const price = mintResp.contractorAdvice?.estimatedCost;
  const priced =
    !unsure &&
    typeof price?.min === 'number' &&
    typeof price.max === 'number' &&
    Number.isFinite(price.min) &&
    Number.isFinite(price.max) &&
    price.min >= 0 &&
    price.max > 0 &&
    price.max >= price.min;
  const recommendedActions: string[] = [];
  if (mintResp.contractorAdvice?.repairNeeded?.length) {
    recommendedActions.push(...mintResp.contractorAdvice.repairNeeded);
  }
  if (mintResp.contractorAdvice?.recommendedTrades?.length) {
    recommendedActions.push(
      `Recommended trades: ${mintResp.contractorAdvice.recommendedTrades.map((trade) => trade.replace(/_/g, ' ')).join(', ')}`
    );
  }
  if (mintResp.homeownerExplanation?.whatToDo) {
    recommendedActions.push(mintResp.homeownerExplanation.whatToDo);
  }
  if (mintResp.homeownerExplanation?.whatIsIt) {
    recommendedActions.push(mintResp.homeownerExplanation.whatIsIt);
  }
  if (!recommendedActions.length && damage?.description)
    recommendedActions.push(damage.description);
  const warnings = [
    ...new Set(
      [
        ...(mintResp.safetyHazards?.criticalFlags ?? []),
        ...(mintResp.safetyHazards?.hazards ?? []).map(
          (item) => item.description
        ),
      ].filter((f) => typeof f === 'string' && f.trim())
    ),
  ];
  if (!warnings.length && mintResp.safetyHazards?.hasCriticalHazards)
    warnings.push(
      'Potential serious hazard flagged. Seek a professional inspection.'
    );
  return {
    warnings,
    urgent,
    damageType: review ? 'Needs inspection' : damageType.replace(/_/g, ' '),
    assessmentId: mintResp.assessmentId,
    severity: unsure ? undefined : damage?.severity,
    estimatedCostMin: priced ? price.min : undefined,
    estimatedCostMax: priced ? price.max : undefined,
    recommendedActions: unsure ? [] : recommendedActions,
    category: review ? 'general_damage' : damageType,
    confidence:
      !unsure &&
      typeof confidence === 'number' &&
      confidence >= 0 &&
      confidence <= 100
        ? Math.round(confidence)
        : undefined,
    ricsConditionRating: unsure ? undefined : mintResp.ricsConditionRating,
    probableCause: unsure ? undefined : mintResp.probableCause,
    needsOnsiteInspection: unsure,
    onsiteInspectionReason: review
      ? 'Arrange a qualified inspection. The photo does not establish the cause, severity or repair cost.'
      : mintResp.onsiteInspectionReason ||
        (generic
          ? 'This photo did not identify a specific issue. Ask a contractor to inspect the area before deciding on repairs.'
          : undefined),
  };
}

class RecaptureRequired extends Error {}
class InvalidAssessment extends Error {}
export function photoCheckError(error: unknown) {
  const status =
    typeof error === 'object' && error && 'statusCode' in error
      ? error.statusCode
      : null;
  if (error instanceof InvalidAssessment)
    return 'The photo check returned an incomplete result. Try again later.';
  if (
    error instanceof PhotoCheckDisabled ||
    (error &&
      typeof error === 'object' &&
      'code' in error &&
      error.code === 'PHOTO_CHECK_DISABLED')
  )
    return 'Photo analysis is not enabled. You can continue without it.';
  if (
    error instanceof PhotoPreparationError ||
    status === 400 ||
    status === 415
  )
    return 'This photo could not be read. Take a new photo or choose another one.';
  if (error instanceof PhotoUploadError)
    return 'The upload failed. Check your connection and try again.';
  if (status === 403)
    return 'This account does not have access to this photo check.';
  if (error instanceof RecaptureRequired || status === 422)
    return 'More evidence is needed. Take a well-lit overview and a close-up.';
  if (status === 401) return 'Sign in again to check your photos.';
  if (
    status === 408 ||
    status === 504 ||
    (error instanceof Error &&
      (error.name === 'AbortError' ||
        error.name === 'TimeoutError' ||
        error.message === 'Request timeout'))
  )
    return 'The photo check timed out. Please try again.';
  if (typeof status === 'number' && status >= 500)
    return 'Photo checks are temporarily unavailable. Try again later.';
  if (status === 429) return 'Photo checks are busy. Please try again later.';
  if (status === 413) return 'This upload is too large. Try a smaller photo.';
  return 'Photo check unavailable. Check your connection and retry.';
}

export async function analyzeWithMintAI(uri: string) {
  return assessJobPhotos([uri]);
}

export async function assessJobPhotos(
  uris: string[],
  description?: string
): Promise<AnalysisResult | ObservationResult> {
  if (!uris.length) throw new Error('Choose a photo first.');
  const lease = currentLease();
  if (!(await photoChecksEnabled())) throw new PhotoCheckDisabled();
  if (currentLease() !== lease) throw new Error('Your sign-in changed.');
  // Match the request schema before uploading any photos for this check.
  const imageUrls = await uploadAssessmentPhotos(uris.slice(0, 4));
  const result = await mobileApiClient.post<
    BuildingAssessmentResponse | ObservationResult
  >(
    '/api/building-surveyor/assess',
    {
      imageUrls,
      analysisConsent: 'quick-photos-v1',
      domain: 'building',
      context: {
        propertyType: 'residential',
        propertyDetails: description?.trim().slice(0, 1000) || undefined,
      },
    },
    { timeout: 300_000 }
  );
  if (currentLease() !== lease) throw new Error('Your sign-in changed.');
  const checked = toMobileResult(result);
  if (
    isObservationResult(checked) &&
    checked.visualEvidence.photos.some((p) => p.photoIndex >= imageUrls.length)
  )
    throw new InvalidAssessment('Unmatched photo evidence.');
  return checked;
}

/** Preserve observation-only results without inventing legacy diagnosis fields. */
export function toMobileResult(
  input: unknown
): AnalysisResult | ObservationResult {
  if (isObservationResult(input)) return input;
  if (
    input &&
    typeof input === 'object' &&
    'protocol' in input &&
    input.protocol === 'observation-only-v1'
  )
    throw new InvalidAssessment('Invalid photo evidence.');
  const parsed = buildingAssessment.safeParse(input);
  if (!parsed.success) throw new InvalidAssessment('Invalid photo evidence.');
  const response = parsed.data;
  if (
    response.evidenceSufficient === false ||
    response.outcome === 'insufficient_evidence' ||
    (!response.damageAssessment?.damageType && !response.needsOnsiteInspection)
  ) {
    throw new RecaptureRequired(
      'More evidence is needed. Take a wider photo and a close-up in good light.'
    );
  }
  return toAnalysisResult(response);
}
