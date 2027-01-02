// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET as access } from '@/app/api/portfolio/access/route';
import {
  GET as workspace,
  POST as setup,
} from '@/app/api/portfolio/workspace/route';
import { GET as properties } from '@/app/api/portfolio/properties/route';
import { GET as directory } from '@/app/api/organizations/[id]/agency-landlords/route';
import { GET as order } from '@/app/api/portfolio/tickets/[id]/work-order/route';
import { GET as tickets } from '@/app/api/portfolio/tickets/route';
import { hasAgencyAccess } from '@/lib/subscription/agency-access';
import { checkPortfolioModeAccess } from '@/lib/middleware/subscription-check';

const db = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: db }));
vi.mock('@/lib/auth', () => ({ getCurrentUserFromCookies: vi.fn() }));
vi.mock('@/lib/services/subscription/SubscriptionService', () => ({
  SubscriptionService: {},
}));

const owned = '11111111-1111-4111-8111-111111111111';
const lapsed = '22222222-2222-4222-8222-222222222222';
const stranger = '33333333-3333-4333-8333-333333333333';
const ticketId = '44444444-4444-4444-8444-444444444444';
const ctx = (id = owned) =>
  ({
    user: { id: 'staff', role: 'homeowner' },
    params: { id },
  }) as never;
const req = (search = '') =>
  new NextRequest('https://local.invalid/api/portfolio/workspace' + search);
const future = '2099-01-01T00:00:00Z';
type Row = Record<string, unknown>;
let rows: Record<string, Row[]>;

// Exercise the real membership, owner-entitlement and resource filters.
// The fake only implements database primitives. Writes are deliberately absent.
function readTable(table: string) {
  let result = [...rows[table]];
  const query = {
    select: () => query,
    eq: (key: string, value: unknown) => {
      result = result.filter((row) => row[key] === value);
      return query;
    },
    is: (key: string, value: unknown) => query.eq(key, value),
    in: (key: string, values: unknown[]) => {
      result = result.filter((row) => values.includes(row[key]));
      return query;
    },
    order: (key: string, options?: { ascending: boolean }) => {
      if (key === 'created_at' && options?.ascending === false)
        result.sort((a, b) => Number(b[key]) - Number(a[key]));
      return query;
    },
    limit: (n: number) => {
      result = result.slice(0, n);
      return query;
    },
    range: () => query,
    maybeSingle: async () => ({ data: result[0] ?? null, error: null }),
    single: async () => ({ data: result[0], error: null }),
    then: (resolve: (v: unknown) => unknown) =>
      resolve({ data: result, error: null, count: result.length }),
  };
  return query;
}

beforeEach(() => {
  vi.resetAllMocks();
  db.from.mockImplementation(readTable);
  db.rpc.mockResolvedValue({ data: { landlords: [] }, error: null });
  rows = {
    profiles: ['staff', 'owner', 'other'].map((id) => ({
      id,
      role: 'homeowner',
      deleted_at: null,
      subscription_status: 'active',
    })),
    organization_memberships: [
      {
        org_id: owned,
        user_id: 'staff',
        status: 'active',
        org_role: 'maintenance_coordinator',
      },
      { org_id: owned, user_id: 'owner', status: 'active', org_role: 'owner' },
      {
        org_id: lapsed,
        user_id: 'staff',
        status: 'active',
        org_role: 'manager',
      },
      { org_id: lapsed, user_id: 'other', status: 'active', org_role: 'owner' },
      {
        org_id: stranger,
        user_id: 'owner',
        status: 'active',
        org_role: 'owner',
      },
    ],
    organizations: [
      {
        id: owned,
        name: 'Covered',
        created_by: 'owner',
        organization_type: 'agency',
      },
      {
        id: lapsed,
        name: 'Expired',
        created_by: 'other',
        organization_type: 'agency',
      },
      {
        id: stranger,
        name: 'Private',
        created_by: 'owner',
        organization_type: 'agency',
      },
    ],
    early_access_grants: [],
    homeowner_subscriptions: [
      {
        homeowner_id: 'owner',
        plan_type: 'agency',
        status: 'trial',
        current_period_end: future,
        created_at: 1,
      },
      {
        homeowner_id: 'other',
        plan_type: 'landlord',
        status: 'active',
        current_period_end: future,
        created_at: 1,
      },
    ],
    properties: [
      { id: 'personal', owner_id: 'staff', org_id: null },
      { id: 'client', owner_id: 'owner', org_id: owned },
      { id: 'different', owner_id: 'owner', org_id: stranger },
    ],
    maintenance_tickets: [
      { id: ticketId, org_id: lapsed },
      { id: 'allowed', org_id: owned },
      { id: 'private', org_id: stranger },
    ],
  };
});

it('provides covered workspace discovery, CRM and inbox without upgrading a free teammate', async () => {
  expect(await (await access(req(), ctx())).json()).toMatchObject({
    allowed: true,
    subscriptionStatus: 'workspace',
    earlyAccessEligible: false,
  });
  expect(await (await workspace(req(), ctx())).json()).toEqual({
    canSetUp: false,
    unlinkedProperties: [],
    workspaces: [
      {
        id: owned,
        name: 'Covered',
        role: 'maintenance_coordinator',
        isBillingOwner: false,
      },
    ],
  });
  expect(await (await tickets(req(), ctx())).json()).toMatchObject({
    orgId: owned,
    tickets: [{ id: 'allowed' }],
  });
  expect((await directory(req(), ctx())).status).toBe(200);
  expect((await checkPortfolioModeAccess('staff')).allowed).toBe(false);
  expect((await setup(req('?orgId=' + owned), ctx())).status).toBe(402);
});

it('isolates personal and workspace properties and rejects membership in another org of the same owner', async () => {
  expect((await properties(req(), ctx())).status).toBe(402);
  expect(
    await (await properties(req('?orgId=' + owned), ctx())).json()
  ).toMatchObject({
    properties: [{ id: 'client' }],
  });
  await expect(
    directory(req('?orgId=' + owned), ctx(stranger))
  ).rejects.toMatchObject({ statusCode: 403 });
  expect(db.rpc).not.toHaveBeenCalled();
});

it('marks only the active creator as billing owner without disclosing their id to staff', async () => {
  const creator = { user: { id: 'owner', role: 'homeowner' } } as never;
  const result = await (await workspace(req(), creator)).json();
  expect(result.canSetUp).toBe(true);
  expect(result.workspaces[0]).toEqual({
    id: owned,
    name: 'Covered',
    role: 'owner',
    isBillingOwner: true,
  });
  rows.organization_memberships[0].org_role = 'owner';
  const staff = await (await workspace(req(), ctx())).json();
  expect(staff.workspaces[0]).toEqual({
    id: owned,
    name: 'Covered',
    role: 'owner',
    isBillingOwner: false,
  });
  expect(staff.canSetUp).toBe(false);
});

it('preserves personal Landlord access but ignores it for unrelated orgs and ticket IDs', async () => {
  rows.homeowner_subscriptions.push({
    homeowner_id: 'staff',
    plan_type: 'landlord',
    status: 'active',
    current_period_end: future,
    created_at: 1,
  });
  expect(await (await properties(req(), ctx())).json()).toMatchObject({
    properties: [{ id: 'personal' }],
  });
  expect((await access(req('?orgId=' + lapsed), ctx())).status).toBe(200);
  expect(
    await (await access(req('?orgId=' + lapsed), ctx())).json()
  ).toMatchObject({ allowed: false });
  expect((await order(req('?orgId=' + owned), ctx(ticketId))).status).toBe(402);
  expect((await directory(req('?orgId=' + owned), ctx(lapsed))).status).toBe(
    402
  );
  expect(db.rpc).not.toHaveBeenCalled();
});

it.each([
  ['agency', 'cancelled', future],
  ['agency', 'trial', '2020-01-01'],
  ['landlord', 'active', future],
])(
  'ends staff access on the newest %s %s record',
  async (plan, status, end) => {
    expect(await hasAgencyAccess('staff', { orgId: owned })).toBe(true);
    rows.homeowner_subscriptions.push({
      homeowner_id: 'owner',
      plan_type: plan,
      status,
      current_period_end: end,
      created_at: 2,
    });
    expect(await hasAgencyAccess('staff', { orgId: owned })).toBe(false);
    expect((await workspace(req(), ctx())).status).toBe(402);
  }
);

it('honours an actual founder grant and rechecks both memberships on every request', async () => {
  rows.homeowner_subscriptions = [];
  expect(await hasAgencyAccess('staff', { orgId: owned })).toBe(false);
  rows.early_access_grants.push({
    user_id: 'owner',
    role: 'homeowner',
    grant_type: 'max_subscription_features',
  });
  expect(await hasAgencyAccess('staff', { orgId: owned })).toBe(true);
  rows.organization_memberships[1].status = 'suspended';
  expect(await hasAgencyAccess('staff', { orgId: owned })).toBe(false);
  rows.organization_memberships[1].status = 'active';
  rows.organization_memberships[0].status = 'suspended';
  await expect(directory(req(), ctx())).rejects.toMatchObject({
    statusCode: 403,
  });
  expect(db.rpc).not.toHaveBeenCalled();
});

it('does not substitute a second paying owner or a contractor company', async () => {
  rows.organization_memberships.push({
    org_id: lapsed,
    user_id: 'owner',
    org_role: 'owner',
    status: 'active',
  });
  expect(await hasAgencyAccess('staff', { orgId: lapsed })).toBe(false);
  rows.organizations[0].organization_type = 'contractor_company';
  await expect(
    hasAgencyAccess('staff', { orgId: owned })
  ).rejects.toMatchObject({ statusCode: 403 });
});

it.each(['tenant', 'field', 'dispatcher', 'accountant'])(
  'excludes the %s role from eligible staff',
  async (role) => {
    rows.organization_memberships[0].org_role = role;
    await expect(directory(req(), ctx())).rejects.toMatchObject({
      statusCode: 403,
    });
    expect((await workspace(req(), ctx())).status).toBe(402);
    expect(db.rpc).not.toHaveBeenCalled();
  }
);
