type Assessment = {
  validation_status: string | null;
  state: unknown;
  outcome: unknown;
};
type Forecast = { job_id: string | null; outcome_occurred: boolean | null };

/** Operational counts only. Validation and risk occurrence are not accuracy labels. */
export function workflowCoverage(
  assessments: Assessment[],
  forecasts: Forecast[]
) {
  const needsPhotos = (a: Assessment) =>
    a.state === 'insufficient_evidence' ||
    a.outcome === 'insufficient_evidence';
  return {
    assessments: assessments.length,
    needsPhotos: assessments.filter(needsPhotos).length,
    otherFailures: assessments.filter(
      (a) => a.validation_status === 'ai_analysis_failed' && !needsPhotos(a)
    ).length,
    awaitingValidation: assessments.filter((a) =>
      ['pending', 'needs_review'].includes(a.validation_status ?? '')
    ).length,
    forecasts: forecasts.length,
    jobs: new Set(forecasts.map((f) => f.job_id).filter(Boolean)).size,
    observed: forecasts.filter((f) => typeof f.outcome_occurred === 'boolean')
      .length,
  };
}
