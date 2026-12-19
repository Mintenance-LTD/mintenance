import React from 'react';
import { Alert } from 'react-native';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ComplianceCertificates } from '../components/ComplianceCertificates';
import { RecurringMaintenance } from '../components/RecurringMaintenance';
import { SpendingAnalytics } from '../components/SpendingAnalytics';
import { PropertyAccessSection } from '../components/PropertyAccessSection';
import {
  isOpenPropertyJob,
  PROPERTY_JOB_STATUS_LABELS,
} from '@mintenance/shared';
const mockGet = jest.fn();
const mockPost = jest.fn();
const mockPatch = jest.fn();
const mockUser = { id: 'owner' };
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    patch: (...args: unknown[]) => mockPatch(...args),
  },
}));
jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: mockUser }),
}));
jest.mock('../../../utils/scheduleRequestKey', () => ({
  scheduleRequest: async () => ({
    key: 'test-request',
    complete: async () => {},
  }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
const clients: QueryClient[] = [];
function wrap(node: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>{node}</QueryClientProvider>
  );
}
beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockPatch.mockReset();
  mockUser.id = 'owner';
});
afterEach(() => clients.splice(0).forEach((client) => client.clear()));
it('clears native access fields and notifies the parent when a stale save is forbidden', async () => {
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const denied = jest.fn();
  mockPatch.mockRejectedValue(
    Object.assign(new Error('Forbidden'), { statusCode: 403 })
  );
  const view = wrap(
    <PropertyAccessSection
      propertyId='property'
      initial={{ access_notes: 'Private instructions' }}
      onAccessDenied={denied}
    />
  );
  clients[0].setQueryData(
    ['property-contacts', 'property'],
    [{ name: 'Private contact' }]
  );
  fireEvent.changeText(
    view.getByPlaceholderText('e.g. Side gate, watch out for the cat.'),
    'Edited instructions'
  );
  await act(async () => fireEvent.press(view.getByText('Save access details')));
  await waitFor(() => expect(denied).toHaveBeenCalledTimes(1));
  expect(
    view.getByPlaceholderText('e.g. Side gate, watch out for the cat.').props
      .value
  ).toBe('');
  expect(
    clients[0].getQueryData(['property-contacts', 'property'])
  ).toBeUndefined();
});

it('preserves a native schedule edit after a revision conflict and sends the loaded version', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockGet.mockResolvedValue({
    schedules: [
      {
        id: 'schedule',
        title: 'Boiler service',
        frequency: 'annual',
        next_due_date: '2027-01-01',
        is_active: true,
        updated_at: '2026-09-22T12:00:00Z',
      },
    ],
  });
  mockPatch.mockRejectedValue(
    new Error('Schedule changed. Reload before editing.')
  );
  const view = wrap(<RecurringMaintenance propertyId='property' editable />);
  await waitFor(() =>
    expect(view.getByLabelText('Edit Boiler service')).toBeTruthy()
  );
  fireEvent.press(view.getByLabelText('Edit Boiler service'));
  fireEvent.changeText(
    view.getByLabelText('Schedule title'),
    'Updated boiler service'
  );
  await act(async () => fireEvent.press(view.getByText('Save Changes')));
  await waitFor(() =>
    expect(alert).toHaveBeenCalledWith(
      'Error',
      'Schedule changed. Reload before editing.'
    )
  );
  expect(mockPatch).toHaveBeenCalledWith(
    '/api/properties/property/recurring-maintenance',
    expect.objectContaining({
      scheduleId: 'schedule',
      expected_updated_at: '2026-09-22T12:00:00Z',
      title: 'Updated boiler service',
    }),
    { timeout: 15000, retries: 0 }
  );
  expect(view.getByLabelText('Schedule title').props.value).toBe(
    'Updated boiler service'
  );
  expect(mockPost).not.toHaveBeenCalled();
  alert.mockRestore();
});
it('shows a certificate connection failure with retry, not invented missing certificates', async () => {
  mockGet
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ certificates: [] });
  const view = wrap(<ComplianceCertificates propertyId='property' />);
  await waitFor(() =>
    expect(
      view.getByText('Could not load certificates. Tap to retry.')
    ).toBeTruthy()
  );
  expect(view.queryByText('Gas Safety')).toBeNull();
  expect(view.queryByText(/^No certificates on file\./)).toBeNull();
  fireEvent.press(view.getByLabelText('Retry loading certificates'));
  await waitFor(() =>
    expect(view.getAllByText(/^No certificates on file\./)).toHaveLength(1)
  );
  expect(view.queryByLabelText('Search certificates')).toBeNull();
  expect(view.queryByLabelText('Retry loading certificates')).toBeNull();
});
it('preserves separate room certificate records and supports search', async () => {
  mockGet.mockResolvedValue({
    certificates: [
      {
        id: 'one',
        cert_type: 'gas_safety',
        certificate_number: 'CERT-1',
        issuer_name: 'Alpha',
      },
      {
        id: 'two',
        cert_type: 'gas_safety',
        certificate_number: 'CERT-2',
        issuer_name: 'Beta',
      },
    ],
  });
  const view = wrap(<ComplianceCertificates propertyId='property' />);
  await waitFor(() => expect(view.getByText('Number: CERT-2')).toBeTruthy());
  fireEvent.changeText(view.getByLabelText('Search certificates'), 'Alpha');
  expect(view.getByText('Number: CERT-1')).toBeTruthy();
  expect(view.queryByText('Number: CERT-2')).toBeNull();
});
it('uses the selected first due date and suppresses duplicate create taps', async () => {
  mockGet.mockResolvedValue({ schedules: [] });
  let finish!: (value: unknown) => void;
  mockPost.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const view = wrap(<RecurringMaintenance propertyId='property' editable />);
  await waitFor(() =>
    expect(view.queryByText('Loading recurring schedules...')).toBeNull()
  );
  fireEvent.press(view.getByLabelText('Add recurring schedule'));
  fireEvent.changeText(
    view.getByLabelText('Schedule title'),
    'Synthetic maintenance'
  );
  fireEvent.changeText(
    view.getByLabelText('First due date, YYYY-MM-DD'),
    '2026-12-15'
  );
  fireEvent.press(view.getByText('Add Schedule'));
  fireEvent.press(view.getByText('Add Schedule'));
  await waitFor(() => expect(mockPost).toHaveBeenCalledTimes(1));
  expect(mockPost).toHaveBeenCalledWith(
    '/api/properties/property/recurring-maintenance',
    expect.objectContaining({
      next_due_date: '2026-12-15',
      frequency: 'monthly',
    }),
    {
      timeout: 15000,
      retries: 0,
      headers: { 'Idempotency-Key': 'test-request' },
    }
  );
  await act(async () =>
    finish({ schedule: { id: 'schedule', property_id: 'property' } })
  );
});
it('uses shared open statuses and describes budgets by creation date', () => {
  expect(isOpenPropertyJob('posted')).toBe(true);
  expect(isOpenPropertyJob('disputed')).toBe(true);
  expect(isOpenPropertyJob('draft')).toBe(false);
  expect(PROPERTY_JOB_STATUS_LABELS.assigned).toBe('Assigned');
  const view = render(
    <SpendingAnalytics
      jobs={[
        {
          id: 'job',
          status: 'completed',
          budget: 100,
          created_at: new Date().toISOString(),
        },
      ]}
    />
  );
  expect(view.getByText('COMPLETED-JOB BUDGETS')).toBeTruthy();
  expect(
    view.getByText('Grouped by job creation month, not payment date.')
  ).toBeTruthy();
});

it('rejects an impossible due date without sending a schedule', async () => {
  mockGet.mockResolvedValue({ schedules: [] });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const view = wrap(<RecurringMaintenance propertyId='property' editable />);
  await waitFor(() =>
    expect(view.queryByText('Loading recurring schedules...')).toBeNull()
  );
  fireEvent.press(view.getByLabelText('Add recurring schedule'));
  fireEvent.changeText(
    view.getByLabelText('Schedule title'),
    'Synthetic maintenance'
  );
  fireEvent.changeText(
    view.getByLabelText('First due date, YYYY-MM-DD'),
    '2026-02-30'
  );
  fireEvent.press(view.getByText('Add Schedule'));
  expect(mockPost).not.toHaveBeenCalled();
  expect(alert).toHaveBeenCalled();
  expect(view.getByDisplayValue('2026-02-30')).toBeTruthy();
  alert.mockRestore();
});

it('preserves schedule input when the server does not confirm the created record', async () => {
  mockGet.mockResolvedValue({ schedules: [] });
  mockPost.mockResolvedValue({});
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const view = wrap(<RecurringMaintenance propertyId='property' editable />);
  await waitFor(() =>
    expect(view.queryByText('Loading recurring schedules...')).toBeNull()
  );
  fireEvent.press(view.getByLabelText('Add recurring schedule'));
  fireEvent.changeText(
    view.getByLabelText('Schedule title'),
    'Synthetic maintenance'
  );
  fireEvent.changeText(
    view.getByLabelText('First due date, YYYY-MM-DD'),
    '2026-12-15'
  );
  fireEvent.press(view.getByText('Add Schedule'));
  await waitFor(() =>
    expect(alert).toHaveBeenCalledWith(
      'Error',
      expect.stringContaining('could not be confirmed')
    )
  );
  expect(view.getByDisplayValue('Synthetic maintenance')).toBeTruthy();
  expect(view.getByDisplayValue('2026-12-15')).toBeTruthy();
  alert.mockRestore();
});

it('preserves a schedule after a connection failure, suppresses double taps, and retries unchanged input', async () => {
  mockGet.mockResolvedValue({ schedules: [] });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  let rejectSave!: (error: Error) => void;
  mockPost.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        rejectSave = reject;
      })
  );
  const view = wrap(<RecurringMaintenance propertyId='property' editable />);
  await waitFor(() =>
    expect(view.queryByText('Loading recurring schedules...')).toBeNull()
  );
  fireEvent.press(view.getByLabelText('Add recurring schedule'));
  fireEvent.changeText(
    view.getByLabelText('Schedule title'),
    'Synthetic interrupted schedule'
  );
  fireEvent.changeText(
    view.getByLabelText('First due date, YYYY-MM-DD'),
    '2027-01-15'
  );
  await act(async () => {
    fireEvent.press(view.getByText('Add Schedule'));
    fireEvent.press(view.getByText('Add Schedule'));
  });
  expect(mockPost).toHaveBeenCalledTimes(1);
  await act(async () => rejectSave(new Error('Network request failed')));
  await waitFor(() => expect(view.getByText('Add Schedule')).toBeTruthy());
  expect(view.getByDisplayValue('Synthetic interrupted schedule')).toBeTruthy();
  expect(view.getByDisplayValue('2027-01-15')).toBeTruthy();
  const originalPayload = mockPost.mock.calls[0][1];
  mockPost.mockResolvedValueOnce({
    schedule: { id: 'confirmed', property_id: 'property' },
  });
  await act(async () => fireEvent.press(view.getByText('Add Schedule')));
  await waitFor(() => expect(view.queryByText('Add Schedule')).toBeNull());
  expect(mockPost).toHaveBeenCalledTimes(2);
  expect(mockPost.mock.calls[1][1]).toEqual(originalPayload);
});

it('shows a pending retry and hides stale certificates after a failed refresh', async () => {
  let finish!: (value: unknown) => void;
  mockGet.mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      })
  );
  const view = wrap(<ComplianceCertificates propertyId='property' />);
  await waitFor(() =>
    expect(view.getByLabelText('Retry loading certificates')).toBeTruthy()
  );
  fireEvent.press(view.getByLabelText('Retry loading certificates'));
  await waitFor(() =>
    expect(view.getByText('Loading certificate records...')).toBeTruthy()
  );
  expect(view.queryByLabelText('Retry loading certificates')).toBeNull();
  await act(async () =>
    finish({ certificates: [{ id: 'cert', cert_type: 'epc' }] })
  );
  await waitFor(() => expect(view.getByText('EPC')).toBeTruthy());
  expect(mockGet).toHaveBeenLastCalledWith(
    '/api/properties/property/compliance',
    expect.objectContaining({
      timeout: 15000,
      retries: 0,
      signal: expect.anything(),
    })
  );
});
it('rejects malformed schedules and permits a manual retry', async () => {
  mockGet
    .mockResolvedValueOnce({ schedules: [null] })
    .mockResolvedValueOnce({ schedules: [] });
  const view = wrap(<RecurringMaintenance propertyId='property' editable />);
  await waitFor(() =>
    expect(view.getByLabelText('Retry loading schedules')).toBeTruthy()
  );
  fireEvent.press(view.getByLabelText('Retry loading schedules'));
  await waitFor(() =>
    expect(view.getByText('No recurring schedules yet')).toBeTruthy()
  );
  expect(mockGet).toHaveBeenCalledTimes(2);
});
it('keeps schedule viewing available without offering mutation controls to viewers', async () => {
  mockGet.mockResolvedValue({
    schedules: [
      {
        id: 'schedule',
        title: 'Boiler service',
        frequency: 'annual',
        next_due_date: '2027-01-01',
        is_active: true,
      },
    ],
  });
  const view = wrap(<RecurringMaintenance propertyId='property' />);
  await waitFor(() => expect(view.getByText('Boiler service')).toBeTruthy());
  expect(view.queryByLabelText('Add recurring schedule')).toBeNull();
  expect(view.queryByLabelText('Edit Boiler service')).toBeNull();
  expect(view.queryByLabelText('Pause Boiler service')).toBeNull();
  expect(view.queryByLabelText('Remove Boiler service')).toBeNull();
});
it('reports a denied certificate request as access unavailable, without automatic retry', async () => {
  mockGet.mockRejectedValue(
    Object.assign(new Error('Forbidden'), { statusCode: 403 })
  );
  const view = wrap(<ComplianceCertificates propertyId='property' />);
  await waitFor(() =>
    expect(view.getByText(/Access unavailable/)).toBeTruthy()
  );
  expect(mockGet).toHaveBeenCalledTimes(1);
  expect(
    view.queryByText('No certificate records have been added.')
  ).toBeNull();
});
