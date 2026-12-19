import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PortfolioActionQueue } from '../components/PortfolioActionQueue';
const mockGet = jest.fn();
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  writeAsStringAsync: jest.fn(),
  StorageAccessFramework: {},
  EncodingType: { UTF8: 'utf8' },
}));
jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'synthetic-manager' } }),
}));
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: { get: (...args: unknown[]) => mockGet(...args) },
}));
let client: QueryClient;
beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => client.clear());
it('loads on expansion, opens the correct property and retrieves the next page', async () => {
  mockGet.mockResolvedValue({
    items: [
      {
        id: 'job',
        kind: 'job',
        property_id: 'property',
        property_name: 'Synthetic home',
        title: 'Repair',
        next_action: 'Assign a contractor',
      },
    ],
    total: 6,
    scope: 'team',
    hasMore: true,
  });
  const open = jest.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <PortfolioActionQueue onOpenProperty={open} />
    </QueryClientProvider>
  );
  expect(mockGet).not.toHaveBeenCalled();
  fireEvent.press(view.getByLabelText('Maintenance action queue'));
  await waitFor(() => expect(view.getByText('Repair')).toBeTruthy());
  fireEvent.press(view.getByText('Open property →'));
  expect(open).toHaveBeenCalledWith('property');
  expect(view.getByText('Showing 1–1 of 6')).toBeTruthy();
  expect(view.queryByLabelText('Previous page')).toBeNull();
  fireEvent.press(view.getByLabelText('Next page'));
  await waitFor(() =>
    expect(mockGet).toHaveBeenCalledWith(
      '/api/portfolio/queue?offset=5&limit=5&scope=team',
      expect.objectContaining({ timeout: 15000, retries: 0 })
    )
  );
  await view.findByText('Showing 6–6 of 6');
  fireEvent.press(view.getByLabelText('Previous page'));
  await view.findByText('Showing 1–1 of 6');
});
it('shows a retry action after a failed load', async () => {
  mockGet.mockRejectedValue(new Error('offline'));
  const view = render(
    <QueryClientProvider client={client}>
      <PortfolioActionQueue onOpenProperty={jest.fn()} />
    </QueryClientProvider>
  );
  fireEvent.press(view.getByLabelText('Maintenance action queue'));
  await waitFor(() =>
    expect(view.getByText('Unable to load actions. Tap to retry.')).toBeTruthy()
  );
});

it.each([true, false])(
  'opens the normal job only with server permission and otherwise opens the scoped repair (%s)',
  async (allowed) => {
    mockGet.mockResolvedValue({
      items: [
        {
          id: 'job-1',
          kind: 'job',
          property_id: 'shared-home',
          property_name: 'Home',
          title: 'Repair',
          next_action: 'Review progress',
          can_open_job: allowed,
        },
      ],
      total: 1,
      scope: 'team',
      hasMore: false,
    });
    const openJob = jest.fn();
    const openProperty = jest.fn();
    const openSharedJob = jest.fn();
    const view = render(
      <QueryClientProvider client={client}>
        <PortfolioActionQueue
          initiallyExpanded
          onOpenProperty={openProperty}
          onOpenJob={openJob}
          onOpenSharedJob={openSharedJob}
        />
      </QueryClientProvider>
    );
    await view.findByText('Repair');
    fireEvent.press(view.getByText('Open job →'));
    if (allowed) {
      expect(openJob).toHaveBeenCalledWith('job-1');
      expect(openSharedJob).not.toHaveBeenCalled();
    } else {
      expect(openSharedJob).toHaveBeenCalledWith('shared-home', 'job-1');
      expect(openJob).not.toHaveBeenCalled();
    }
    expect(openProperty).not.toHaveBeenCalled();
    view.unmount();
  }
);
it('filters on the server and hides management controls for a viewer', async () => {
  mockGet.mockImplementation((url: string) =>
    Promise.resolve({
      scope: url.includes('scope=mine') ? 'mine' : 'team',
      items: url.includes('scope=mine')
        ? []
        : [
            {
              id: 'job',
              kind: 'job',
              property_id: 'home',
              property_name: 'Home',
              title: 'Repair',
              next_action: 'Review progress',
              can_manage_followup: false,
              assignment_status: 'needs_reassignment',
            },
          ],
      total: url.includes('scope=mine') ? 0 : 6,
      hasMore: !url.includes('scope=mine'),
    })
  );
  const view = render(
    <QueryClientProvider client={client}>
      <PortfolioActionQueue initiallyExpanded onOpenProperty={jest.fn()} />
    </QueryClientProvider>
  );
  await view.findByText('Repair');
  expect(view.getByText('Responsible: Needs reassignment')).toBeTruthy();
  expect(view.queryByText('Manage follow-up')).toBeNull();
  fireEvent.press(view.getByText('Next'));
  await waitFor(() =>
    expect(mockGet).toHaveBeenCalledWith(
      expect.stringContaining('offset=5'),
      expect.anything()
    )
  );
  fireEvent.press(view.getByLabelText('Mine queue'));
  await view.findByText('No follow-ups assigned to you.');
  expect(mockGet).toHaveBeenCalledWith(
    '/api/portfolio/queue?offset=0&limit=5&scope=mine',
    expect.anything()
  );
});
it('does not label a legacy unfiltered response as Mine', async () => {
  mockGet.mockResolvedValue({
    scope: 'team',
    items: [],
    total: 0,
    hasMore: false,
  });
  const view = render(
    <QueryClientProvider client={client}>
      <PortfolioActionQueue initiallyExpanded onOpenProperty={jest.fn()} />
    </QueryClientProvider>
  );
  await view.findByText('No actions in the team queue.');
  fireEvent.press(view.getByLabelText('Mine queue'));
  await view.findByText('Unable to load actions. Tap to retry.');
  expect(view.queryByText('No follow-ups assigned to you.')).toBeNull();
});

it('opens the exact repair case from a tenant report without falling back to the property', async () => {
  mockGet.mockImplementation((url: string) =>
    Promise.resolve(
      url.startsWith('/api/portfolio/queue')
        ? {
            items: [
              {
                id: 'first-report',
                kind: 'report',
                property_id: 'property',
                property_name: 'Home',
                title: 'First leak',
                next_action: 'Review',
              },
              {
                id: 'target-report',
                kind: 'report',
                property_id: 'property',
                property_name: 'Home',
                title: 'Second leak',
                next_action: 'Review',
              },
            ],
            total: 2,
            scope: 'team',
            hasMore: false,
          }
        : {
            role: 'manager',
            status: 'acknowledged',
            messages: [],
            hasMore: false,
            pageOffset: 0,
            summary: {
              category: 'plumbing',
              description: 'Exact second report',
              created_at: '2026-11-26T10:00:00Z',
            },
          }
    )
  );
  const onOpenProperty = jest.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <PortfolioActionQueue initiallyExpanded onOpenProperty={onOpenProperty} />
    </QueryClientProvider>
  );
  fireEvent.press(await view.findByLabelText('Open repair case: Second leak'));
  await view.findByText('Exact second report');
  expect(mockGet).toHaveBeenCalledWith(
    expect.stringContaining('reportId=target-report&'),
    expect.anything()
  );
  expect(
    mockGet.mock.calls.some(([url]) => url.includes('reportId=first-report'))
  ).toBe(false);
  expect(onOpenProperty).not.toHaveBeenCalled();
});
