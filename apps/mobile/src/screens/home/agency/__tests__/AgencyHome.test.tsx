import React from 'react';
import { Text } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AgencyHome } from '../AgencyHome';
import { agencyIntent } from '../agencyWorkspace';

const mockGet = jest.fn();
const mockPost = jest.fn();
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
}));
jest.mock('../../../../utils/mobileApiClient', () => ({
  mobileApiClient: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

const userId = 'agent';
const orgId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const dashboard = '/api/portfolio/dashboard?orgId=';
const draft = { agency_name: 'Sample Lettings', agency_portfolio_size: 38 };
const property = {
  id: 'property-id',
  property_name: 'Test House',
  address: null,
};
const ticket = {
  id: 'ticket-id',
  title: 'Broken tap',
  priority: 'urgent',
  status: 'open',
  sla_due_at: null,
  property_id: property.id,
};
const org = {
  id: orgId,
  name: 'Agency One',
  organization_type: 'agency',
  myRole: 'manager',
  isBillingOwner: false,
};
const client = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
function home(meta: Record<string, unknown> = {}) {
  return render(
    <QueryClientProvider client={client()}>
      <AgencyHome
        userId={userId}
        session={{ user: { id: userId, user_metadata: meta } }}
      >
        <Text>Personal properties</Text>
      </AgencyHome>
    </QueryClientProvider>
  );
}

function fixture(organizations: (typeof org)[], canSetUp = false) {
  const state = {
    organizations,
    allowed: true,
    covered: [orgId],
    canSetUp,
    responseOrg: '',
    properties: [property],
  };
  mockGet.mockImplementation(async (path: string) => {
    if (path === '/api/user/organizations')
      return { organizations: state.organizations };
    if (path === '/api/portfolio/access') return { allowed: state.allowed };
    if (path === '/api/portfolio/workspace')
      return {
        workspaces: state.organizations
          .filter(({ id }) => state.covered.includes(id))
          .map(({ id, name, myRole }) => ({ id, name, role: myRole })),
        canSetUp: state.canSetUp,
        unlinkedProperties: state.properties,
      };
    if (path.startsWith(dashboard))
      return {
        orgId: state.responseOrg || path.slice(dashboard.length),
        open: 7,
        urgent: 3,
        overdue: 1,
        properties: 4,
        team: 2,
        latest: [ticket],
      };
    throw new Error('Unplanned endpoint');
  });
  return state;
}

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockNavigate.mockReset();
});

it('keeps ordinary homeowners on personal home and ignores unrelated or malformed intent', async () => {
  fixture([{ ...org, myRole: 'tenant' }]);
  const screen = home({ ...draft, agency_portfolio_size: -1 });
  await screen.findByText('Personal properties');
  expect(mockGet).toHaveBeenCalledTimes(1);
  expect(
    agencyIntent({ user: { id: 'other', user_metadata: draft } }, userId)
  ).toBeNull();
});

it('uses the owner details for setup only and requires a separate plan review', async () => {
  fixture([]).allowed = false;
  const screen = home({ ...draft, role: 'owner', org_id: orgId, agency: true });
  await screen.findByText('Sample Lettings');
  expect(screen.queryByText('Team inbox')).toBeNull();
  expect(screen.queryByText('Test House')).toBeNull();
  expect(mockNavigate).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Review Agency plan'));
  expect(mockNavigate).toHaveBeenCalledWith('ProfileTab', {
    screen: 'Subscription',
    params: { focus: 'agency' },
    initial: false,
  });
  expect(mockPost).not.toHaveBeenCalled();
  expect(mockGet.mock.calls.map(([url]) => url)).toEqual([
    '/api/user/organizations',
    '/api/portfolio/access',
  ]);
});

it('lets a covered owner link one selected property once and rechecks access before opening the workspace', async () => {
  const state = fixture([], true);
  mockPost.mockImplementation(async () => {
    state.organizations = [{ ...org, myRole: 'owner', isBillingOwner: true }];
    return { orgId };
  });
  const screen = home(draft);
  await screen.findByText('Link your first property');
  expect(screen.queryByText('Review Agency plan')).toBeNull();
  fireEvent.press(screen.getByText('Create workspace and link property'));
  expect(mockPost).not.toHaveBeenCalled();
  fireEvent.press(screen.getByText('Test House'));
  fireEvent.press(screen.getByText('Create workspace and link property'));
  await screen.findByText('Broken tap');
  expect(mockPost).toHaveBeenCalledTimes(1);
  expect(mockPost).toHaveBeenCalledWith(
    '/api/portfolio/workspace',
    {
      propertyId: property.id,
      workspace: { action: 'create', name: draft.agency_name },
    },
    { retries: 0 }
  );
  expect(
    mockGet.mock.calls.filter(([url]) => url === '/api/user/organizations')
  ).toHaveLength(2);
});

it('keeps property creation separate when there is no unlinked property', async () => {
  fixture([], true).properties = [];
  const screen = home(draft);
  fireEvent.press(await screen.findByText('Add a property'));
  expect(mockNavigate).toHaveBeenCalledWith('ProfileTab', {
    screen: 'AddProperty',
    initial: false,
  });
  expect(mockPost).not.toHaveBeenCalled();
});

it('does not retry a workspace creation if its response was lost', async () => {
  const state = fixture([], true);
  mockPost.mockImplementation(async () => {
    state.organizations = [{ ...org, myRole: 'owner', isBillingOwner: true }];
    throw new Error('Connection interrupted');
  });
  const screen = home(draft);
  fireEvent.press(await screen.findByText('Test House'));
  fireEvent.press(screen.getByText('Create workspace and link property'));
  await screen.findByText(/could not confirm the workspace/);
  expect(screen.queryByText('Create workspace and link property')).toBeNull();
  fireEvent.press(screen.getByText('Refresh access'));
  await screen.findByText('Broken tap');
  expect(mockPost).toHaveBeenCalledTimes(1);
});

it('does not request company records for a tenant or unsupported role', async () => {
  fixture([
    { ...org, myRole: 'viewer' },
    { ...org, id: otherId, myRole: 'tenant' },
  ]);
  const screen = home();
  await screen.findByText('Personal properties');
  expect(mockGet).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Team inbox')).toBeNull();
});

it('loads a covered team with scoped actions and no personal properties or plan prompts', async () => {
  fixture([org]);
  const screen = home(draft);
  await screen.findByText('Broken tap');
  expect(screen.getByText('4 properties · 2 team members')).toBeTruthy();
  expect(screen.getByText('7')).toBeTruthy();
  expect(screen.queryByText('Personal properties')).toBeNull();
  expect(screen.queryByText('Test House')).toBeNull();
  expect(screen.queryByText('Review Agency plan')).toBeNull();
  fireEvent.press(screen.getByText('Team inbox'));
  fireEvent.press(screen.getByText('Landlord CRM'));
  fireEvent.press(screen.getByText('Broken tap'));
  expect(mockNavigate.mock.calls).toEqual([
    [
      'ProfileTab',
      { screen: 'PortfolioInbox', params: { orgId }, initial: false },
    ],
    ['ProfileTab', { screen: 'AgencyCrm', params: { orgId }, initial: false }],
    [
      'ProfileTab',
      {
        screen: 'PortfolioInbox',
        params: { orgId, ticketId: ticket.id },
        initial: false,
      },
    ],
  ]);
  expect(mockPost).not.toHaveBeenCalled();
});

it('never offers an upgrade for lapsed staff or reuses another workspace’s coverage', async () => {
  fixture([
    { ...org, myRole: 'maintenance_coordinator' },
    { ...org, id: otherId, name: 'Agency Two' },
  ]);
  const screen = home(draft);
  await screen.findByText('Broken tap');
  expect(screen.getByText('Landlord CRM')).toBeTruthy();
  fireEvent.press(screen.getByText('Agency Two'));
  await screen.findByText(/Ask your agency owner/);
  expect(screen.queryByText('Review Agency plan')).toBeNull();
  expect(screen.queryByText('Broken tap')).toBeNull();
  expect(mockGet.mock.calls.some(([url]) => url === dashboard + otherId)).toBe(
    false
  );
});

it.each([
  ['owner', false, false],
  ['owner', true, true],
  ['manager', true, false],
  ['maintenance_coordinator', false, false],
] as const)(
  'only the original billing owner can review a lapsed plan (%s, %s)',
  async (myRole, isBillingOwner, showPlan) => {
    fixture([{ ...org, myRole, isBillingOwner }]).allowed = false;
    const screen = home({ ...draft, isBillingOwner: true });
    await screen.findByText('Agency One');
    expect(!!screen.queryByText('Review Agency plan')).toBe(showPlan);
    expect(screen.queryByText('Team inbox')).toBeNull();
    expect(mockPost).not.toHaveBeenCalled();
  }
);

it('does not render a different organization’s metrics, tickets or actions', async () => {
  fixture([org]).responseOrg = otherId;
  const screen = home();
  await screen.findByText(/Could not verify access/);
  expect(screen.queryByText('Broken tap')).toBeNull();
  expect(screen.queryByText('Team inbox')).toBeNull();
});

it('removes previously visible team data when refresh finds no active membership', async () => {
  const state = fixture([org]);
  const screen = home();
  await screen.findByText('Broken tap');
  state.organizations = [];
  fireEvent.press(screen.getByText('Refresh access'));
  await waitFor(() =>
    expect(screen.getByText('Personal properties')).toBeTruthy()
  );
  expect(screen.queryByText('Broken tap')).toBeNull();
});
