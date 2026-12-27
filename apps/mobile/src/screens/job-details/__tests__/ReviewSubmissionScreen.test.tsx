import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { ReviewSubmissionScreen } from '../ReviewSubmissionScreen';
import { mobileApiClient } from '../../../utils/mobileApiClient';

jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: { post: jest.fn() },
}));
jest.mock('../../../utils/haptics', () => ({
  HapticService: { selection: jest.fn(), success: jest.fn(), error: jest.fn() },
}));
jest.mock('../../../navigation/hooks', () => ({ goBackSafe: jest.fn() }));

const comment = 'They were careful and left the room tidy.';
const enterReview = () => {
  const ui = render(
    <ReviewSubmissionScreen
      navigation={
        {} as React.ComponentProps<typeof ReviewSubmissionScreen>['navigation']
      }
      route={{
        key: 'review',
        name: 'ReviewSubmission',
        params: { jobId: 'job' },
      }}
    />
  );
  fireEvent.press(ui.getByLabelText('5 stars'));
  fireEvent.changeText(ui.getByPlaceholderText(/Was the work tidy/), comment);
  return ui;
};

beforeEach(() => {
  jest.mocked(mobileApiClient.post).mockReset();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

it('retains the comment and resends the same rating after an unconfirmed save', async () => {
  jest
    .mocked(mobileApiClient.post)
    .mockRejectedValueOnce(
      Object.assign(new Error('An unexpected error occurred'), {
        statusCode: 500,
      })
    )
    .mockResolvedValueOnce({ success: true, reviewId: 'saved' });
  const ui = enterReview();
  fireEvent.press(ui.getByLabelText('Would recommend: Yes'));
  fireEvent.press(ui.getByLabelText('Submit review'));
  await waitFor(() =>
    expect(Alert.alert).toHaveBeenCalledWith(
      'Review not confirmed',
      expect.stringContaining('same review')
    )
  );
  expect(ui.getByDisplayValue(comment)).toBeTruthy();
  fireEvent.press(ui.getByLabelText('Submit review'));
  await waitFor(() =>
    expect(Alert.alert).toHaveBeenCalledWith(
      'Review submitted',
      expect.any(String),
      expect.any(Array)
    )
  );
  for (const attempt of [1, 2]) {
    expect(mobileApiClient.post).toHaveBeenNthCalledWith(
      attempt,
      '/api/jobs/job/review',
      { rating: 5, comment, wouldRecommend: true }
    );
  }
});

it('shows actionable validation feedback and omits unanswered recommendations', async () => {
  const message = 'Can only review completed jobs';
  jest
    .mocked(mobileApiClient.post)
    .mockRejectedValueOnce(
      Object.assign(new Error(message), { statusCode: 400 })
    );
  const ui = enterReview();
  fireEvent.press(ui.getByLabelText('Submit review'));
  await waitFor(() =>
    expect(Alert.alert).toHaveBeenCalledWith('Review not confirmed', message)
  );
  expect(mobileApiClient.post).toHaveBeenCalledWith('/api/jobs/job/review', {
    rating: 5,
    comment,
  });
});
