import React from 'react';
import { Linking } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AgencyOperations } from '../AgencyOperations';
import { certificateStatus, londonDate, shiftMonth } from '../agencyReports';
import type { AgencySpace } from '../agencyWorkspace';
import { workspaceWebUrl } from '../../../properties/components/portfolioInboxModel';

const mockGet = jest.fn();
jest.mock('../../../../utils/mobileApiClient', () => ({
  mobileApiClient: { get: (...args: unknown[]) => mockGet(...args) },
}));
const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const owner: AgencySpace = {
  id,
  covered: true,
  name: 'Synthetic agency',
  role: 'owner',
  isBillingOwner: true,
};
const manager = { ...owner, role: 'manager', isBillingOwner: false };
const coordinator = { ...manager, role: 'maintenance_coordinator' };
const home = { propertyId: other, property: 'Sample home' };
const certificate = { ...home, kind: 'epc', room: null, expiry: '2020-01-01' };
const cost = {
  ...home,
  landlord: 'Test landlord',
  landlordId: id,
  invoiced: 3500,
  paid: 10000,
  repairs: 1,
};
const contractor = {
  name: 'Test plumber',
  sent: 3,
  accepted: 2,
  completed: 1,
  minutes: 83,
};
const host = 'https://staging.example.invalid';
const originalSite = process.env.EXPO_PUBLIC_WEB_URL;
const originalEnv = process.env.EXPO_PUBLIC_ENVIRONMENT;
let client: QueryClient;
function html(workspace: AgencySpace) {
  return (
    <QueryClientProvider client={client}>
      <AgencyOperations workspace={workspace} userId='staff' />
    </QueryClientProvider>
  );
}
function reply(url: string, rows: unknown[]) {
  const search = new URL(url, host).searchParams;
  return {
    orgId: search.get('orgId'),
    section: search.get('section'),
    month: search.get('month'),
    rows,
  };
}
beforeEach(() => {
  process.env.EXPO_PUBLIC_WEB_URL = host;
  process.env.EXPO_PUBLIC_ENVIRONMENT = 'staging';
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  mockGet.mockReset();
});
afterEach(() => {
  client.clear();
  jest.restoreAllMocks();
  if (originalSite === undefined) delete process.env.EXPO_PUBLIC_WEB_URL;
  else process.env.EXPO_PUBLIC_WEB_URL = originalSite;
  if (originalEnv === undefined) delete process.env.EXPO_PUBLIC_ENVIRONMENT;
  else process.env.EXPO_PUBLIC_ENVIRONMENT = originalEnv;
});
it('uses London civil dates, whole months and independent certificate dates', () => {
  expect(londonDate(new Date('2026-06-30T23:30:00Z'))).toBe('2026-07-01');
  expect(shiftMonth('2027-01', -1)).toBe('2026-12');
  expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  expect(certificateStatus('2027-01-31', '2027-01-01')).toBe(
    'Due within 30 days'
  );
  expect(certificateStatus('2027-02-01', '2027-01-01')).toBe(
    'Due in 31–90 days'
  );
  expect(certificateStatus(null, '2027-01-01')).toBe('Check records');
});
it('allows coordinators to check current certificate records without requesting other reports', async () => {
  mockGet.mockImplementation(async (url) =>
    reply(url, [certificate, { ...certificate, expiry: null, kind: null }])
  );
  const view = render(html(coordinator));
  expect(mockGet).not.toHaveBeenCalled();
  fireEvent.press(view.getByText('Certificates'));
  await view.findByText('Expired');
  expect(view.getByText('Check records')).toBeTruthy();
  expect(view.queryByText('Spending')).toBeNull();
  expect(view.queryByText('Contractors')).toBeNull();
  expect(view.queryByText('Previous month')).toBeNull();
  expect(view.queryByText('Import properties on the website')).toBeNull();
  expect(mockGet).toHaveBeenCalledWith(
    '/api/portfolio/operations?orgId=' +
      id +
      '&section=certificates&month=' +
      londonDate().slice(0, 7),
    expect.objectContaining({ retries: 0 })
  );
});
it('keeps negative corrections in whole-penny totals and opens the scoped statement page', async () => {
  mockGet.mockImplementation(async (url) =>
    reply(url, [cost, { ...cost, invoiced: -500, paid: -300 }])
  );
  const view = render(html(manager));
  fireEvent.press(view.getByText('Spending'));
  await view.findByText('£30.00 invoiced · £97.00 paid');
  expect(view.queryByText('Import properties on the website')).toBeNull();
  fireEvent.press(view.getByText('Export a statement on the website'));
  expect(Linking.openURL).toHaveBeenCalledWith(
    host + '/agency?orgId=' + id + '&view=spending'
  );
  fireEvent.press(view.getByText('Next month'));
  expect(mockGet).toHaveBeenCalledTimes(1);
  fireEvent.press(view.getByText('Previous month'));
  await waitFor(() =>
    expect(mockGet).toHaveBeenLastCalledWith(
      '/api/portfolio/operations?orgId=' +
        id +
        '&section=spending&month=' +
        shiftMonth(londonDate().slice(0, 7), -1),
      expect.anything()
    )
  );
});
it('shows actual responses and enables imports for the billing owner only', async () => {
  mockGet.mockImplementation(async (url) =>
    reply(url, [contractor, { ...contractor, name: 'No reply', minutes: null }])
  );
  const view = render(html(owner));
  fireEvent.press(view.getByText('Contractors'));
  await view.findByText('Average response 1h 23m');
  expect(view.getByText('No response time recorded')).toBeTruthy();
  fireEvent.press(view.getByText('Import properties on the website'));
  expect(Linking.openURL).toHaveBeenCalledWith(
    host + '/agency?orgId=' + id + '&view=properties'
  );
  view.rerender(html({ ...owner, isBillingOwner: false }));
  expect(view.queryByText('Import properties on the website')).toBeNull();
  view.rerender(html(coordinator));
  expect(view.queryByText('Test plumber')).toBeNull();
});
it.each([
  { orgId: other },
  { month: '1800-01' },
  { section: 'contractors' },
  { rows: [{ ...cost, paid: 'bad' }] },
])('does not render a mismatched or malformed report %#', async (overrides) => {
  mockGet.mockImplementation(async (url) => ({
    ...reply(url, [cost]),
    ...overrides,
  }));
  const view = render(html(owner));
  fireEvent.press(view.getByText('Spending'));
  await view.findByText(/Could not verify this report/);
  expect(view.queryByText('Sample home')).toBeNull();
  expect(view.queryByText('Export a statement on the website')).toBeNull();
});
it.each([
  { ...owner, covered: false },
  { ...owner, role: 'tenant' },
])('offers no data or owner actions to excluded viewers %#', (space) => {
  const view = render(html(space));
  expect(view.queryByText('Certificates')).toBeNull();
  expect(view.queryByText('Import properties on the website')).toBeNull();
  expect(mockGet).not.toHaveBeenCalled();
});
it('never sends workspace references to a production, insecure or credential-bearing staging URL', () => {
  for (const url of [
    'https://www.mintenance.co.uk',
    'http://stage.example.invalid',
    'https://synthetic@stage.example.invalid',
    '',
  ]) {
    process.env.EXPO_PUBLIC_WEB_URL = url;
    expect(
      workspaceWebUrl('/agency?orgId=' + id + '&view=properties')
    ).toBeNull();
  }
});
