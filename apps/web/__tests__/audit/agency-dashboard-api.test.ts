// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/portfolio/dashboard/route';

const mocks = vi.hoisted(() => ({ from: vi.fn(), subscription: vi.fn() }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: mocks.from },
}));
vi.mock('@/lib/middleware/subscription-check', () => ({
  requirePortfolioModeSubscription: mocks.subscription,
}));

const orgId = 'c0d97612-f7a6-42f3-afd7-7de64290760c';
const other = '32e65b47-be8b-48c3-afaa-1e9d53b73112';
const now = '2027-01-15T12:00:00.000Z';
const past = '2027-01-15T11:59:59.999Z';
const future = '2027-01-15T12:00:00.001Z';
const actor = { user: { id: 'staff', role: 'homeowner' } } as never;
const load = (query = '?orgId=' + orgId) =>
  GET(
    new NextRequest('https://local.invalid/api/portfolio/dashboard' + query),
    actor
  );

type Row = Record<string, unknown>;
let records: Record<string, Row[]>;
let failure: 'database' | 'missing-count' | undefined;
const reads: {
  table: string;
  org?: unknown;
  count: boolean;
  limit?: number;
}[] = [];

// Keep the real requireOrgRole lookup. Each database query independently
// filters rows so a missing org constraint would include the other agency.
function from(table: string) {
  let rows = [...records[table]];
  const read: (typeof reads)[number] = { table, count: false };
  const query = {
    select: (_: string, options?: { head: boolean; count: string }) => {
      read.count = options?.head === true && options.count === 'exact';
      return query;
    },
    eq: (key: string, value: unknown) => {
      if (key === 'org_id') read.org = value;
      rows = rows.filter((row) => row[key] === value);
      return query;
    },
    in: (key: string, values: unknown[]) => {
      rows = rows.filter((row) => values.includes(row[key]));
      return query;
    },
    lt: (key: string, value: string) => {
      expect(key).toBe('sla_due_at');
      expect(value).toBe(now);
      rows = rows.filter(
        (row) => row[key] !== null && String(row[key]) < value
      );
      return query;
    },
    order: () => query,
    limit: (n: number) => {
      read.limit = n;
      rows = rows.slice(0, n);
      return query;
    },
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (resolve: (result: unknown) => unknown) => {
      reads.push(read);
      const failed = table === 'properties';
      return resolve({
        data: read.count ? null : rows,
        count: failed && failure === 'missing-count' ? null : rows.length,
        error:
          failed && failure === 'database' ? new Error('Read failed') : null,
      });
    },
  };
  return query;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.setSystemTime(new Date(now));
  failure = undefined;
  reads.length = 0;
  mocks.from.mockImplementation(from);
  mocks.subscription.mockResolvedValue(null);
  records = {
    properties: [{ org_id: orgId }, { org_id: other }],
    organization_memberships: [
      {
        org_id: orgId,
        user_id: 'staff',
        org_role: 'maintenance_coordinator',
        status: 'active',
      },
      { org_id: orgId, user_id: 'payer', org_role: 'owner', status: 'active' },
      {
        org_id: orgId,
        user_id: 'tenant',
        org_role: 'tenant',
        status: 'active',
      },
      {
        org_id: orgId,
        user_id: 'former',
        org_role: 'manager',
        status: 'suspended',
      },
      {
        org_id: other,
        user_id: 'different',
        org_role: 'manager',
        status: 'active',
      },
    ],
    maintenance_tickets: [
      {
        id: 'late',
        org_id: orgId,
        status: 'open',
        priority: 'urgent',
        sla_due_at: past,
      },
      { id: 'exactly due', org_id: orgId, status: 'triaged', sla_due_at: now },
      {
        id: 'upcoming',
        org_id: orgId,
        status: 'in_progress',
        sla_due_at: future,
      },
      { id: 'unscheduled', org_id: orgId, status: 'blocked', sla_due_at: null },
      {
        id: 'finished',
        org_id: orgId,
        status: 'resolved',
        priority: 'urgent',
        sla_due_at: past,
      },
      {
        id: 'private',
        org_id: other,
        status: 'open',
        priority: 'urgent',
        sla_due_at: past,
      },
    ],
  };
});

afterEach(() => {
  vi.useRealTimers();
});

it('scopes every count and recent ticket to the selected workspace and counts only strictly overdue open work', async () => {
  const response = await load();
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(mocks.subscription).toHaveBeenCalledWith(expect.anything(), 'staff', {
    orgId,
  });
  const data = await response.json();
  expect(data).toMatchObject({
    orgId,
    properties: 1,
    team: 2,
    open: 4,
    urgent: 1,
    overdue: 1,
  });
  expect(data.latest.map((ticket: Row) => ticket.id)).toEqual([
    'late',
    'exactly due',
    'upcoming',
    'unscheduled',
  ]);
  expect(reads).toHaveLength(6);
  expect(reads.every((read) => read.org === orgId)).toBe(true);
  expect(reads.filter((read) => read.count)).toHaveLength(5);
  expect(reads.find((read) => !read.count)).toEqual({
    table: 'maintenance_tickets',
    org: orgId,
    count: false,
    limit: 6,
  });
});

it('returns the subscription denial before any role or dashboard reads', async () => {
  mocks.subscription.mockResolvedValue(
    Response.json({ feature: 'agency_workspace' }, { status: 402 })
  );
  expect((await load()).status).toBe(402);
  expect(mocks.from).not.toHaveBeenCalled();
});

it.each(['', '?orgId=', '?orgId=wrong'])(
  'rejects a missing or malformed org %s before checks',
  async (query) => {
    await expect(load(query)).rejects.toMatchObject({ statusCode: 400 });
    expect(mocks.subscription).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  }
);

it.each([
  [other, 'active', 'manager'],
  [orgId, 'suspended', 'manager'],
  [orgId, 'active', 'tenant'],
  [orgId, 'active', 'dispatcher'],
])(
  'rejects a mismatched org or unqualified membership %s %s %s before counts',
  async (id, status, role) => {
    Object.assign(records.organization_memberships[0], {
      status,
      org_role: role,
    });
    await expect(load('?orgId=' + id)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(mocks.subscription).toHaveBeenCalledWith(
      expect.anything(),
      'staff',
      { orgId: id }
    );
    expect(mocks.from.mock.calls).toEqual([['organization_memberships']]);
    expect(reads).toHaveLength(0);
  }
);

it.each(['database', 'missing-count'] as const)(
  'fails closed on %s instead of reporting zero',
  async (problem) => {
    failure = problem;
    await expect(load()).rejects.toThrow(
      problem === 'database' ? 'Read failed' : 'Workspace count unavailable'
    );
  }
);
