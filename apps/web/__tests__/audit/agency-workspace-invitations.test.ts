// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST as invite } from '@/app/api/organizations/[id]/invite/route';
import {
  GET as preview,
  POST as accept,
  DELETE as decline,
} from '@/app/api/organizations/accept-invite/route';

const db = vi.hoisted(() => ({
  from: vi.fn(),
  identity: vi.fn(),
  coverage: vi.fn(),
  send: vi.fn(),
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    from: db.from,
    auth: { admin: { getUserById: db.identity } },
  },
}));
vi.mock('@/lib/middleware/subscription-check', () => ({
  requirePortfolioModeSubscription: db.coverage,
}));
vi.mock('@/lib/services/payment/FeeCalculationService', () => ({
  FeeCalculationService: {},
}));
vi.mock('@/lib/email-service', () => ({
  EmailService: { sendEmail: db.send },
}));
vi.mock('@/lib/env', () => ({
  env: { NEXT_PUBLIC_APP_URL: 'https://www.mintenance.co.uk' },
  getAppUrl: () => 'https://www.mintenance.co.uk',
}));

const orgId = '51000000-0000-4000-8000-000000000001';
const token = '51000000-0000-4000-8000-000000000002';
const email = 'staff@example.test';
const origin = 'https://mintenance-qa.vercel.app';
const account = { user: { id: 'staff', email } } as never;
const actor = { user: { id: 'owner' }, params: { id: orgId } } as never;
const post = (body: object, method = 'POST') =>
  new NextRequest(origin + '/api/organizations/accept-invite', {
    method,
    body: JSON.stringify(body),
  });
const send = (role = 'maintenance_coordinator') =>
  invite(post({ email, role }), actor);
const join = () => accept(post({ token, role: 'owner' }), account);

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let revokeWhileClaiming = false;
function store(table: string) {
  const filters: ((row: Row) => boolean)[] = [];
  let inserted: Row | undefined;
  let changes: Row | undefined;
  function run() {
    if (revokeWhileClaiming && changes?.accepted_by)
      tables.organization_invitations[0].revoked_at = 'revoked';
    const records = inserted
      ? [inserted]
      : tables[table].filter((row) => filters.every((f) => f(row)));
    if (inserted) tables[table].push(inserted);
    if (changes) for (const row of records) Object.assign(row, changes);
    return records.map((row) => ({ ...row }));
  }
  const query = {
    select: () => query,
    eq: (key: string, value: unknown) => {
      filters.push((row) => row[key] === value);
      return query;
    },
    is: (key: string, value: unknown) => query.eq(key, value),
    update: (data: Row) => {
      changes = data;
      return query;
    },
    insert: (data: Row) => {
      inserted =
        table === 'organization_invitations'
          ? {
              id: 'inv',
              invitation_token: token,
              accepted_at: null,
              revoked_at: null,
              created_at: '2027-01-01',
              ...data,
            }
          : { id: 'membership', ...data };
      return query;
    },
    maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
    single: async () => ({ data: run()[0], error: null }),
    then: (resolve: (v: unknown) => unknown) =>
      resolve({ data: run(), error: null }),
  };
  return query;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubEnv('VERCEL_URL', 'mintenance-qa.vercel.app');
  revokeWhileClaiming = false;
  tables = {
    organizations: [
      {
        id: orgId,
        name: 'Team <North>',
        organization_type: 'agency',
        created_by: 'owner',
      },
    ],
    organization_memberships: [
      {
        id: 'm',
        org_id: orgId,
        user_id: 'owner',
        org_role: 'owner',
        status: 'active',
      },
    ],
    profiles: [{ id: 'staff', email, role: 'homeowner', deleted_at: null }],
    organization_invitations: [],
  };
  db.from.mockImplementation(store);
  db.identity.mockResolvedValue({
    data: { user: { email, email_confirmed_at: '2026-01-01' } },
  });
  db.send.mockResolvedValue(true);
  db.coverage.mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());

it('sends an existing account a preview-only staff email without granting membership or charging', async () => {
  const response = await send();
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ added: false, invitationId: 'inv' });
  const message = db.send.mock.calls[0][0];
  expect(message.to).toBe(email);
  expect(message.html).toContain('Team &lt;North&gt;');
  for (const part of [message.text, message.html]) {
    expect(part).toContain(origin + '/accept-invite?token=' + token);
    expect(part).toContain('maintenance coordinator');
    expect(part).toContain('does not start a subscription');
    expect(part).not.toMatch(/mintenance\.co\.uk|tenant|landlord/i);
  }
  expect(tables.organization_memberships).toHaveLength(1);
});

it('accepts a verified staff invitation only once and ignores client-supplied roles', async () => {
  await send();
  expect(await (await join()).json()).toEqual({
    success: true,
    orgId,
    role: 'maintenance_coordinator',
  });
  expect(db.coverage).toHaveBeenLastCalledWith(expect.anything(), 'owner', {
    orgId,
  });
  expect(tables.organization_memberships[1]).toMatchObject({
    user_id: 'staff',
    org_role: 'maintenance_coordinator',
    status: 'active',
  });
  tables.organization_memberships[1].status = 'suspended';
  await expect(join()).rejects.toThrow('already accepted');
  expect(tables.organization_memberships[1].status).toBe('suspended');
});

it('redacts a mismatched preview and verifies the intended email before declining or joining', async () => {
  await send();
  const other = { user: { id: 'other', email: 'other@example.test' } } as never;
  expect(
    await (
      await preview(new NextRequest(origin + '/?token=' + token), other)
    ).json()
  ).toEqual({ matchesYou: false });
  db.identity.mockResolvedValue({
    data: { user: { email, email_confirmed_at: null } },
  });
  await expect(decline(post({ token }, 'DELETE'), account)).rejects.toThrow(
    'verified email'
  );
  await expect(join()).rejects.toThrow('verified email');
  expect(tables.organization_memberships).toHaveLength(1);
});

it('allows verified decline despite a lapsed plan and does not grant access', async () => {
  await send();
  db.coverage.mockResolvedValue(Response.json({}, { status: 402 }));
  expect((await join()).status).toBe(402);
  expect((await decline(post({ token }, 'DELETE'), account)).status).toBe(200);
  await expect(join()).rejects.toThrow('revoked');
  expect(tables.organization_memberships).toHaveLength(1);
});

it('denies a revoked invitation during the conditional claim', async () => {
  await send();
  revokeWhileClaiming = true;
  await expect(join()).rejects.toThrow('no longer available');
  expect(tables.organization_memberships).toHaveLength(1);
});

it('rejects a pending link from before removal and only permits a later invitation', async () => {
  await send();
  tables.organization_memberships.push({
    id: 'm2',
    org_id: orgId,
    user_id: 'staff',
    org_role: 'manager',
    status: 'suspended',
    updated_at: '2027-01-02',
  });
  await expect(join()).rejects.toThrow('add you again');
  tables.organization_invitations[0].created_at = '2027-01-03';
  expect((await join()).status).toBe(200);
  expect(tables.organization_memberships[1]).toMatchObject({
    status: 'active',
    org_role: 'maintenance_coordinator',
  });
});

it('rejects invitations when the issuing manager has lost access', async () => {
  await send();
  tables.organization_memberships[0].status = 'suspended';
  await expect(join()).rejects.toMatchObject({ statusCode: 403 });
  expect(tables.organization_memberships).toHaveLength(1);
});

it('rejects unrelated roles and disallows managers inviting an owner', async () => {
  await expect(send('field')).rejects.toThrow('staff role');
  tables.organization_memberships[0].org_role = 'manager';
  await expect(send('owner')).rejects.toThrow('Only owners');
  expect(db.send).not.toHaveBeenCalled();
});

it('never falls back to production when a preview URL is missing', async () => {
  vi.stubEnv('VERCEL_URL', '');
  await expect(send()).rejects.toMatchObject({ statusCode: 503 });
  expect(db.send).not.toHaveBeenCalled();
  expect(tables.organization_invitations).toHaveLength(0);
});

it('revokes an unsent invitation and reports provider failure', async () => {
  db.send.mockResolvedValue(false);
  await expect(send()).rejects.toMatchObject({ statusCode: 503 });
  expect(tables.organization_invitations[0].revoked_at).toBeTruthy();
  await expect(join()).rejects.toThrow('revoked');
});
