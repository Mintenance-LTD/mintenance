import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { AssessmentDetailScreen } from '../AssessmentDetailScreen';

const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));
jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'synthetic-owner' } }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('../../../components/ai/ReportObservation', () => ({
  ReportObservation: () => null,
}));
jest.mock('../../job-details/components', () => ({
  AIAnalysisCard: () => null,
}));
jest.mock('../AssessmentMaintenanceHandoff', () => ({
  AssessmentMaintenanceHandoff: () => null,
}));

it('shows signed photos without an unusable analysis button or invented findings', async () => {
  mockGet.mockResolvedValue({
    id: 'saved',
    status: 'pending',
    canRetry: true,
    photoChecksEnabled: false,
    assessment: null,
    images: [
      { image_index: 0, image_url: 'https://storage.example/1' },
      { image_index: 1, image_url: null },
    ],
  });
  const view = render(
    <AssessmentDetailScreen
      navigation={{ goBack: jest.fn() }}
      route={{ params: { assessmentId: 'saved' } }}
    />
  );
  expect(await view.findByText(/AI checks are not enabled/)).toBeTruthy();
  expect(view.getByLabelText('Saved photo 1')).toBeTruthy();
  expect(view.getByText('Photo 2 unavailable')).toBeTruthy();
  expect(view.queryByText('Analyse saved photos')).toBeNull();
});

it('requests a saved check only after the user sees the scope and chooses to send', async () => {
  mockGet.mockResolvedValue({
    id: 'saved',
    status: 'pending',
    canRetry: true,
    photoChecksEnabled: true,
    assessment: null,
    images: [{ image_index: 0, image_url: 'https://storage.example/1' }],
  });
  const view = render(
    <AssessmentDetailScreen
      navigation={{ goBack: jest.fn() }}
      route={{ params: { assessmentId: 'saved' } }}
    />
  );
  expect(
    await view.findByText(
      /first four saved photos.*your notes.*property type and age/
    )
  ).toBeTruthy();
  expect(mockPost).not.toHaveBeenCalled();
  fireEvent.press(view.getByText('Analyse saved photos'));
  await waitFor(() =>
    expect(mockPost).toHaveBeenCalledWith(
      '/api/assessments/saved/analyze',
      { analysisConsent: 'property-photos-v1' },
      { timeout: 300000 }
    )
  );
});
