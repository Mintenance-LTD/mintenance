import { isAssessmentUnassessable } from '@mintenance/shared';
import type { Phase1BuildingAssessment } from '@/lib/services/building-surveyor/types';
import type { VisualObservation } from '@/lib/services/building-surveyor/generator/visual-observation';

export type Sign = VisualObservation['observations'][number]['kind'];
export type DemoReview = {
  decision: 'escalate';
  diagnosisStatus: 'not_established';
  action: 'urgent' | 'retake' | 'review';
  retakePhoto?: number;
  signs: Sign[];
};

export function retake(photoIndex?: number): DemoReview {
  return {
    decision: 'escalate',
    diagnosisStatus: 'not_established',
    action: 'retake',
    signs: [],
    ...(photoIndex != null &&
    Number.isInteger(photoIndex) &&
    photoIndex >= 0 &&
    photoIndex < 3
      ? { retakePhoto: photoIndex + 1 }
      : {}),
  };
}

/** No prose, diagnoses, price ranges or scores cross the public boundary. */
export function publicReview(
  assessment: Partial<Phase1BuildingAssessment>
): DemoReview {
  const { safetyHazards, damageAssessment, visualEvidence, captureWarnings } =
    assessment;
  const urgent =
    safetyHazards?.hasCriticalHazards ||
    safetyHazards?.hazards?.some(
      (h) =>
        ['critical', 'high'].includes(h.severity) ||
        ['immediate', 'urgent'].includes(h.urgency)
    ) ||
    assessment.findings?.some((h) => h.severity === 'dangerous') ||
    damageAssessment?.severity === 'dangerous' ||
    ['urgent', 'immediate'].includes(assessment.urgency?.urgency ?? '');
  if (urgent)
    return {
      action: 'urgent',
      decision: 'escalate',
      diagnosisStatus: 'not_established',
      signs: [],
    };
  const insufficient = visualEvidence?.photos.find(
    (p) => p.observation.outcome === 'insufficient_evidence'
  );
  if (
    insufficient ||
    captureWarnings?.length ||
    isAssessmentUnassessable(assessment)
  ) {
    return retake(insufficient?.photoIndex ?? captureWarnings?.[0]?.photoIndex);
  }
  const signs = new Set<Sign>();
  for (const photo of visualEvidence?.photos ?? []) {
    for (const item of photo.observation.observations) {
      if (
        ['crack', 'surface_loss', 'corrosion', 'staining', 'other'].includes(
          item.kind
        )
      )
        signs.add(item.kind);
    }
  }
  return {
    action: 'review',
    decision: 'escalate',
    diagnosisStatus: 'not_established',
    signs: [...signs],
  };
}
