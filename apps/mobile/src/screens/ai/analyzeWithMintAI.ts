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
  /** 0-100 percentage (not 0-1). */
  confidence?: number;
  /** RICS condition rating: 1 routine, 2 repair needed, 3 serious/urgent. */
  ricsConditionRating?: 1 | 2 | 3;
  probableCause?: string;
  /** Abstention: photos insufficient for a reliable diagnosis. */
  needsOnsiteInspection?: boolean;
  onsiteInspectionReason?: string;
}

/** Subset of Phase1BuildingAssessment the mobile screen actually uses. */
interface BuildingAssessmentResponse {
  assessmentId?: string;
  outcome?: string;
  evidenceSufficient?: boolean;
  safetyHazards?: {
    hasCriticalHazards?: boolean;
    criticalFlags?: string[];
    hazards?: { description: string }[];
  };
  damageAssessment?: {
    damageType?: string;
    severity?: 'early' | 'developing' | 'significant' | 'dangerous';
    confidence?: number;
    description?: string;
  };
  contractorAdvice?: {
    recommendedTrades?: string[];
    repairNeeded?: string[];
    estimatedCost?: { min?: number; max?: number; recommended?: number };
  };
  homeownerExplanation?: {
    whatIsIt?: string;
    whyItHappened?: string;
    whatToDo?: string;
  };
  ricsConditionRating?: 1 | 2 | 3;
  probableCause?: string;
  needsOnsiteInspection?: boolean;
  onsiteInspectionReason?: string;
}

export function toAnalysisResult(
  mintResp: BuildingAssessmentResponse
): AnalysisResult {
  const damage = mintResp.damageAssessment;
  const damageType = damage?.damageType?.trim() || 'Unclassified';
  const generic = /^(general[ _-]damage|unknown|unclassified)$/i.test(
    damageType
  );
  const unsure = mintResp.needsOnsiteInspection === true || generic;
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
    damageType: damageType.replace(/_/g, ' '),
    assessmentId: mintResp.assessmentId,
    severity: unsure ? undefined : damage?.severity,
    estimatedCostMin: priced ? price.min : undefined,
    estimatedCostMax: priced ? price.max : undefined,
    recommendedActions: unsure ? [] : recommendedActions,
    category: damageType,
    confidence:
      !unsure &&
      typeof confidence === 'number' &&
      confidence >= 0 &&
      confidence <= 100
        ? Math.round(confidence)
        : undefined,
    ricsConditionRating: unsure ? undefined : mintResp.ricsConditionRating,
    probableCause: unsure ? undefined : mintResp.probableCause,
    needsOnsiteInspection: generic || mintResp.needsOnsiteInspection,
    onsiteInspectionReason:
      mintResp.onsiteInspectionReason ||
      (generic
        ? 'This photo did not identify a specific issue. Ask a contractor to inspect the area before deciding on repairs.'
        : undefined),
  };
}

class RecaptureRequired extends Error {}
export function photoCheckError(error: unknown) {
  const status =
    typeof error === 'object' && error && 'statusCode' in error
      ? error.statusCode
      : null;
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
const UPLOAD_TIMEOUT_MS = 60_000;

const EXT_CONTENT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

export async function analyzeWithMintAI(uri: string) {
  return assessJobPhotos([uri]);
}

export async function assessJobPhotos(
  uris: string[],
  description?: string
): Promise<AnalysisResult | ObservationResult> {
  if (!uris.length) throw new Error('Choose a photo first.');
  const form = new FormData();
  uris.forEach((uri, index) => {
    const raw =
      (uri.split(/[?#]/)[0] ?? '').split('.').pop()?.toLowerCase() ?? '';
    const ext = Object.hasOwn(EXT_CONTENT_TYPES, raw) ? raw : 'jpg';
    form.append('photos', {
      uri,
      name: `repair-${index}.${ext}`,
      type: EXT_CONTENT_TYPES[ext],
    } as unknown as Blob);
  });
  const uploaded = await mobileApiClient.postFormData<{
    urls: string[];
    skipped?: number[];
  }>('/api/assessments/photo-upload', form, UPLOAD_TIMEOUT_MS);
  if (
    uploaded?.urls?.length !== uris.length ||
    uploaded.skipped?.length ||
    uploaded.urls.some((url) => !url.startsWith('https://'))
  ) {
    throw new Error(
      'Some photos could not be uploaded. Choose clear photos and try again.'
    );
  }
  const result = await mobileApiClient.post<
    BuildingAssessmentResponse | ObservationResult
  >(
    '/api/building-surveyor/assess',
    {
      imageUrls: uploaded.urls,
      domain: 'building',
      context: {
        propertyType: 'residential',
        propertyDetails: description?.trim() || undefined,
      },
    },
    { timeout: 300_000 }
  );
  if (!result) throw new Error('No photo check was returned.');
  return toMobileResult(result);
}

/** Preserve observation-only results without inventing legacy diagnosis fields. */
export function toMobileResult(
  response: BuildingAssessmentResponse | ObservationResult
): AnalysisResult | ObservationResult {
  if (isObservationResult(response)) return response;
  if ('protocol' in response && response.protocol === 'observation-only-v1')
    throw new Error('Invalid photo evidence.');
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
