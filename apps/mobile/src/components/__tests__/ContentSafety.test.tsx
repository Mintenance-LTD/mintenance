import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import {
  ContactControls,
  ReportContent,
  SafetyDecisions,
} from '../ContentSafety';
import { mobileApiClient } from '../../utils/mobileApiClient';
jest.mock('../../utils/mobileApiClient', () => ({
  mobileApiClient: { get: jest.fn(), post: jest.fn() },
}));
const api = mobileApiClient as jest.Mocked<typeof mobileApiClient>;
const id = '11111111-1111-4111-8111-111111111111';
beforeEach(() => {
  jest.clearAllMocks();
  api.post.mockResolvedValue({ ticketId: 'case' } as never);
});
it('submits a private report without supplying a sender or evidence', async () => {
  const view = render(<ReportContent kind='message' subjectId={id} />);
  fireEvent.press(view.getByText('Report message'));
  fireEvent.changeText(
    view.getByLabelText('What happened?'),
    'Repeated threats'
  );
  fireEvent.press(view.getByText('Send report'));
  await waitFor(() =>
    expect(Alert.alert).toHaveBeenCalledWith(
      'Report received',
      expect.any(String)
    )
  );
  expect(api.post).toHaveBeenCalledWith('/api/safety', {
    action: 'report',
    kind: 'message',
    reason: 'harassment',
    subjectId: id,
    details: 'Repeated threats',
  });
});
it('blocks the conversation and provides a route to support', async () => {
  api.get.mockResolvedValue({ blocked: false } as never);
  const change = jest.fn();
  const support = jest.fn();
  const view = render(
    <ContactControls
      jobId='job'
      peerId='peer'
      blocked={false}
      change={change}
      onSupport={support}
    />
  );
  await waitFor(() => expect(change).toHaveBeenCalledTimes(2));
  fireEvent.press(view.getByText('Block user'));
  await waitFor(() => expect(change).toHaveBeenCalledWith(true));
  expect(api.post).toHaveBeenCalledWith('/api/safety', {
    action: 'block',
    blocked: true,
    jobId: 'job',
    peerId: 'peer',
  });
  fireEvent.press(view.getByText('Support'));
  expect(support).toHaveBeenCalled();
});
it('requests an independent appeal', async () => {
  api.get.mockResolvedValue({
    reports: [
      {
        id,
        kind: 'review',
        date: '2026-12-23',
        decision: 'removed',
        canAppeal: true,
        appeal: null,
      },
    ],
  } as never);
  const view = render(<SafetyDecisions />);
  fireEvent.press(view.getByText('Safety decisions and appeals'));
  fireEvent.press(await view.findByText('Appeal decision'));
  fireEvent.changeText(
    view.getByLabelText('Appeal details'),
    'I have supporting records'
  );
  fireEvent.press(view.getByText('Send appeal'));
  await waitFor(() =>
    expect(Alert.alert).toHaveBeenCalledWith(
      'Appeal received',
      expect.any(String)
    )
  );
  expect(api.post).toHaveBeenCalledWith('/api/safety', {
    action: 'appeal',
    reportId: id,
    details: 'I have supporting records',
  });
});
