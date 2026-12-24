import { Image } from 'react-native';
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

/** Subset of Phase1BuildingAssessment the mobile screen actually uses. */
interface BuildingAssessmentResponse {
  assessmentId?: string;
  outcome?: string;
  decisionResult?: { decision?: string };
  diagnosisStatus?: string;
  urgency?: { urgency?: string };
  captureWarnings?: { reason?: string }[];
  evidenceSufficient?: boolean;
  safetyHazards?: {
    hasCriticalHazards?: boolean;
    criticalFlags?: string[];
    hazards?: { description: string; severity?: string; urgency?: string }[];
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

// Re-encode locally instead of forwarding the original with camera metadata.
// Keep aspect ratio, avoid upscaling and remove only the new cache files.
async function preparePhoto(uri: string) {
  const { manipulateAsync, SaveFormat } =
    await import('expo-image-manipulator');
  const { width, height } = await Image.getSize(uri);
  if (!width || !height) throw new Error('Unreadable photo');
  const resize =
    width > height
      ? { width: Math.min(width, 1600) }
      : { height: Math.min(height, 1600) };
  const output = await manipulateAsync(uri, [{ resize }], {
    format: SaveFormat.JPEG,
    compress: 0.8,
  });
  if (!output?.uri || output.uri === uri)
    throw new Error('Photo could not be prepared');
  return output.uri;
}

export async function analyzeWithMintAI(uri: string) {
  return assessJobPhotos([uri]);
}

export async function assessJobPhotos(
  uris: string[],
  description?: string
): Promise<AnalysisResult | ObservationResult> {
  if (!uris.length) throw new Error('Choose a photo first.');
  const { removeTemporary } =
    await import('../../services/walkthrough/sampleSurface');
  const form = new FormData();
  const prepared: string[] = [];
  let uploaded: { urls: string[]; skipped?: number[] } | null | undefined;
  try {
    for (const [index, uri] of uris.entries()) {
      const cleaned = await preparePhoto(uri);
      prepared.push(cleaned);
      form.append('photos', {
        uri: cleaned,
        name: `repair-${index}.jpg`,
        type: 'image/jpeg',
      } as unknown as Blob);
    }
    uploaded = await mobileApiClient.postFormData<{
      urls: string[];
      skipped?: number[];
    }>('/api/assessments/photo-upload', form, UPLOAD_TIMEOUT_MS);
  } finally {
    for (const uri of prepared) removeTemporary(uri);
  }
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
