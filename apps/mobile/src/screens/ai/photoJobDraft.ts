import { randomUUID } from 'expo-crypto';
import {
  isObservationResult,
  type ObservationResult,
} from '../../services/observationResult';
import type { AnalysisResult } from './analyzeWithMintAI';

type Draft = {
  key: string;
  userId: string;
  uri: string;
  description: string;
  result: AnalysisResult | ObservationResult | null;
  expires: number;
};
let pending: Draft | undefined;

// Only an opaque key enters navigation state. Never load a file path supplied by a deep link.
export function preparePhotoDraft(
  userId: string,
  uri: string,
  result: AnalysisResult | ObservationResult | null
) {
  const description = !result
    ? ''
    : isObservationResult(result)
      ? result.visualEvidence.photos
          .flatMap((p) => p.observation.observations.map((o) => o.description))
          .join(' ')
      : result.needsOnsiteInspection
        ? 'I would like an inspection of the area in the photo.'
        : `Please inspect the area shown in the photo. Possible issue: ${result.damageType}.`;
  pending = {
    key: randomUUID(),
    userId,
    uri,
    result,
    description: description.slice(0, 1000),
    expires: Date.now() + 300000,
  };
  return pending.key;
}
export function readPhotoDraft(key?: string, userId?: string) {
  if (
    !pending ||
    !key ||
    pending.key !== key ||
    pending.userId !== userId ||
    pending.expires < Date.now()
  )
    return;
  return pending;
}
export function forgetPhotoDraft(key?: string) {
  if (pending?.key === key) pending = undefined;
}
