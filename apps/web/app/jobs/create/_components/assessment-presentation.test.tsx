import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PhotosStep } from './photos-step';
import { AssessmentSummary } from './review-step-assessment';

const assessment = {
  damageAssessment: {
    damageType: 'water_damage',
    severity: 'significant',
    description: 'Ceiling stain',
    confidence: 98,
  },
  safetyHazards: {
    hasSafetyHazards: true,
    overallSafetyScore: 50,
    criticalFlags: ['Inspect ceiling'],
  },
  urgency: { urgency: 'within_week', reasoning: 'Visible stain' },
  estimatedCost: { min: 200, max: 100, confidence: 99 },
  compliance: { complianceScore: 95, flags: ['Check installation'] },
};

it('presents readable suggestions and preserves the hazard text', () => {
  render(
    <PhotosStep
      imagePreviews={[]}
      onFileChange={vi.fn()}
      onRemoveImage={vi.fn()}
      isAssessing={false}
      assessment={assessment}
    />
  );
  expect(screen.getByText(/water damage/i)).toBeInTheDocument();
  expect(screen.getByText('Possible safety concerns')).toBeInTheDocument();
  expect(screen.getByText('Inspect ceiling')).toBeInTheDocument();
});

it('keeps review flags without unverified percentages or inverted prices', () => {
  const { container } = render(
    <AssessmentSummary assessment={assessment} onViewDetails={vi.fn()} />
  );
  expect(screen.getByText('Inspect ceiling')).toBeInTheDocument();
  expect(screen.getByText('Check installation')).toBeInTheDocument();
  expect(screen.getByText(/within week/i)).toBeInTheDocument();
  expect(container.textContent).not.toMatch(/%|£|water_damage/);
});
