import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssessmentResults } from './AssessmentResults';
import { publicReview } from './demo-review';

afterEach(cleanup);
describe('Mint AI public demo results', () => {
  it.each([0, 95])(
    'suppresses even an explicit score (%i), repair prices and diagnosis on escalation',
    (confidence) => {
      const result = publicReview({
        damageAssessment: {
          damageType: 'unverified',
          description: 'no danger',
          confidence,
          severity: 'early',
          location: 'here',
          detectedItems: [],
        },
        decisionResult: { decision: 'escalate' } as never,
        contractorAdvice: { estimatedCost: { min: 1234, max: 5678 } } as never,
      });
      render(<AssessmentResults result={result} reset={vi.fn()} />);
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(screen.getByRole('heading')).toBe(document.activeElement);
      expect(screen.getByRole('heading').textContent).toMatch(
        confidence ? /professional inspection/ : /Retake/
      );
      expect(document.body.textContent).not.toMatch(
        /%|1234|5678|unverified|no danger|feedback/i
      );
    }
  );

  it('asks for review on inconclusive input without a specific finding', () => {
    const result = publicReview({ needsOnsiteInspection: true });
    expect(result).toEqual({
      action: 'review',
      signs: [],
      diagnosisStatus: 'not_established',
      decision: 'escalate',
    });
  });

  it('keeps urgent action above retake guidance and gives an emergency route', () => {
    const result = publicReview({
      captureWarnings: [{ photoIndex: 1, reason: 'soft_focus' }],
      safetyHazards: {
        hasCriticalHazards: true,
        hazards: [],
        overallSafetyScore: 0,
      },
    });
    render(<AssessmentResults result={result} reset={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toMatch(
      /^Potential serious hazard.*999/
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('names the photo to retake when detail is insufficient', () => {
    const result = publicReview({
      captureWarnings: [{ photoIndex: 1, reason: 'soft_focus' }],
    });
    render(<AssessmentResults result={result} reset={vi.fn()} />);
    expect(screen.getByRole('heading').textContent).toMatch(/Retake/);
    expect(screen.getByText(/Photo 2 needs/)).toBeTruthy();
  });
});
