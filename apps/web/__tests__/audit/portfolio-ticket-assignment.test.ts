// @vitest-environment node
import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET as list } from '@/app/api/portfolio/tickets/route';
import { GET as detail, PATCH } from '@/app/api/portfolio/tickets/[id]/route';

const db = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  access: vi.fn(),
  report: vi.fn(),
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: db }));
vi.mock('@/lib/middleware/subscription-check', () => ({
  requirePortfolioModeSubscription: db.access,
}));
vi.mock('@/lib/services/property-team/PropertyTeamService', () => ({
  PropertyTeamService: {},
}));
vi.mock('@/lib/reports/agency-ticket', () => ({
  getTenantReportLink: db.report,
}));

const uuid = (n: number) =>
  '11111111-1111-4111-8111-' + String(n).padStart(12, '0');
const org = uuid(1);
const other = uuid(2);
const ticketId = uuid(3);
const actor = uuid(4);
const agent = uuid(5);
const tenant = uuid(6);
const ctx = {
  user: { id: actor, role: 'homeowner' },
  params: { id: ticketId },
};
const base = 'https://local.invalid/api/portfolio/tickets';
const read = (suffix = '') =>
  list(new NextRequest(base + '?orgId=' + org + suffix), ctx as never);
const get = () => detail(new NextRequest(base + '/' + ticketId), ctx as never);
const assign = (assignedTo: string | null, extra: object = {}) =>
  PATCH(
    new NextRequest(base + '/' + ticketId, {
      method: 'PATCH',
      body: JSON.stringify({ assignedTo, ...extra }),
    }),
    ctx as never
  );
type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;

beforeEach(() => {
  vi.resetAllMocks();
  ctx.user.role = 'homeowner';
  const member = (
    user_id: string,
    org_role: string,
    status = 'active',
    org_id = org
  ) => ({ user_id, org_id, org_role, status });
  const ticket = (
    id: string,
    assigned_to: string | null,
    status = 'open',
    org_id = org
  ) => ({ id, assigned_to, status, org_id, reported_by: actor });
  tables = {
    organization_memberships: [
      member(actor, 'maintenance_coordinator'),
      member(agent, 'manager'),
      member(tenant, 'tenant'),
      member(uuid(7), 'owner', 'suspended'),
      member(uuid(8), 'manager', 'active', other),
      member(uuid(9), 'dispatcher'),
      member(uuid(10), 'owner', 'invited'),
      member(uuid(11), 'owner'),
      member(uuid(12), 'owner'),
      member(uuid(13), 'owner'),
    ],
    profiles: Array.from({ length: 10 }, (_, i) => ({
      id: uuid(i + 4),
      first_name: 'Member',
      last_name: String(i + 4),
      email: 'private@example.invalid',
      role: i === 7 ? 'contractor' : 'homeowner',
      deleted_at: i === 8 ? '2027-01-02' : null,
    })),
    maintenance_tickets: [
      ticket(ticketId, null),
      ticket(uuid(23), agent),
      ticket(uuid(24), actor, 'closed'),
      ticket(uuid(25), actor),
      ticket(uuid(26), actor, 'open', other),
    ],
    ticket_updates: [],
    portfolio_assessment_sources: [],
  };
  db.from.mockImplementation((table: string) => {
    let rows = [...tables[table]];
    let max = Infinity;
    const query = {
      select: () => query,
      order: () => query,
      limit: (n: number) => {
        max = n;
        return query;
      },
      eq: (key: string, value: unknown) => {
        rows = rows.filter((row) => row[key] === value);
        return query;
      },
      is: (key: string, value: unknown) => query.eq(key, value),
      in: (key: string, values: unknown[]) => {
        rows = rows.filter((row) => values.includes(row[key]));
        return query;
      },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown) =>
        resolve({ data: rows.slice(0, max), error: null }),
    };
    return query;
  });
  db.rpc.mockResolvedValue({
    data: { id: ticketId, assigned_to: agent },
    error: null,
  });
  db.access.mockResolvedValue(null);
  db.report.mockResolvedValue(null);
});

it('lists only active, eligible profiles from this workspace without contact details', async () => {
  const response = await read();
  const { staff, tickets } = await response.json();
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(staff).toHaveLength(3);
  expect(staff).toContainEqual({
    id: agent,
    name: 'Member 5',
    role: 'manager',
  });
  expect(staff.map((person: Row) => person.id)).toEqual(
    expect.arrayContaining([actor, agent, uuid(13)])
  );
  expect(tickets).toHaveLength(4);
  expect(db.access).toHaveBeenCalledWith(expect.anything(), actor, {
    orgId: org,
  });
  expect((await (await get()).json()).staff).toEqual(staff);
});
it.each([
  ['mine', uuid(25)],
  ['unassigned', ticketId],
  [agent, uuid(23)],
])(
  'filters by %s with status and a limit on the server',
  async (value, expected) => {
    const { tickets } = await (
      await read('&assignee=' + value + '&status=open&limit=1')
    ).json();
    expect(tickets.map((ticket: Row) => ticket.id)).toEqual([expected]);
  }
);
it('does not disclose a workspace staff directory or report URL to a tenant', async () => {
  tables.organization_memberships[0].org_role = 'tenant';
  expect((await (await read()).json()).staff).toEqual([]);
  expect(await (await get()).json()).toMatchObject({
    staff: [],
    sourceReportUrl: null,
  });
  expect(db.report).not.toHaveBeenCalled();
  await expect(read('&assignee=mine')).rejects.toMatchObject({
    statusCode: 403,
  });
  expect(db.from).not.toHaveBeenCalledWith('profiles');
});
it('respects loss of sponsor coverage before fetching team data or writing', async () => {
  db.access.mockResolvedValue(new Response(null, { status: 402 }));
  expect((await read()).status).toBe(402);
  expect((await assign(agent)).status).toBe(402);
  expect(db.from).not.toHaveBeenCalledWith('profiles');
  expect(db.rpc).not.toHaveBeenCalled();
});
it('sends an assignment, status and internal note to one transaction and derives the actor', async () => {
  const changes = {
    status: 'triaged',
    resolutionNote: 'Site visit',
    expectedAssignedTo: null,
  };
  await assign(agent, { ...changes, actorId: uuid(20), orgId: other });
  expect(db.rpc).toHaveBeenCalledWith('update_portfolio_ticket', {
    p_ticket_id: ticketId,
    p_actor_id: actor,
    p_changes: { assignedTo: agent, ...changes },
  });
});
it('clears a departed assignee using the existing ticket value as a precondition', async () => {
  tables.maintenance_tickets[0].assigned_to = uuid(7);
  await assign(null);
  expect(db.rpc).toHaveBeenCalledWith(
    'update_portfolio_ticket',
    expect.objectContaining({
      p_changes: { assignedTo: null, expectedAssignedTo: uuid(7) },
    })
  );
});
it.each([6, 7, 8, 9, 10, 11, 12])(
  'rejects invalid target %i on writes and filters',
  async (n) => {
    await expect(assign(uuid(n))).rejects.toMatchObject({ statusCode: 400 });
    await expect(read('&assignee=' + uuid(n))).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(db.rpc).not.toHaveBeenCalled();
  }
);
it.each(['tenant', 'viewer', 'accountant', 'dispatcher', 'field'])(
  'blocks assignment and clearing by %s, even for an admin caller',
  async (role) => {
    tables.organization_memberships[0].org_role = role;
    ctx.user.role = 'admin';
    await expect(assign(agent)).rejects.toMatchObject({ statusCode: 403 });
    await expect(assign(null)).rejects.toMatchObject({ statusCode: 403 });
    expect(db.rpc).not.toHaveBeenCalled();
  }
);
it('rejects stale assignments on read and while obtaining the write lock', async () => {
  await expect(
    assign(agent, { expectedAssignedTo: actor })
  ).rejects.toMatchObject({ statusCode: 409 });
  expect(db.rpc).not.toHaveBeenCalled();
  db.rpc.mockResolvedValue({ error: { code: '40001' } });
  await expect(assign(agent)).rejects.toMatchObject({ statusCode: 409 });
});
