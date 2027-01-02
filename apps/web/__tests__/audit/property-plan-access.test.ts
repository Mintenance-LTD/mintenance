// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  actor: 'owner',
  role: 'homeowner',
  deleted: false,
  founder: false,
  errorTable: '',
  count: 0 as number | null,
  subscription: null as null | {
    plan_type: string;
    status: string;
    current_period_end: string | null;
  },
  save: vi.fn(),
  filters: vi.fn(),
  order: vi.fn(),
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, fn: Function) => (req: NextRequest) =>
    fn(req, {
      user: { id: m.actor, role: 'homeowner' },
      params: { id: 'property' },
    }),
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  createRequestScopedClient: () => null,
  serverSupabase: {
    from: (table: string) => {
      const read = () => ({
        data:
          table === 'profiles'
            ? { role: m.role, deleted_at: m.deleted ? '2026-01-01' : null }
            : table === 'early_access_grants'
              ? m.founder
                ? { role: 'homeowner' }
                : null
              : table === 'homeowner_subscriptions'
                ? m.subscription
                : table === 'property_team_members'
                  ? { role: 'manager' }
                  : { owner_id: 'owner', id: 'property' },
        error: m.errorTable === table ? { code: '08006' } : null,
        count: m.count,
      });
      const q = {
        select: () => q,
        eq: (field: string, value: string) => {
          m.filters(table, field, value);
          return q;
        },
        order: (field: string, args: unknown) => {
          m.order(field, args);
          return q;
        },
        limit: () => q,
        gte: async () => ({ data: [], error: null }),
        single: async () => read(),
        maybeSingle: async () => read(),
        then: (resolve: Function) => resolve(read()),
      };
      return q;
    },
  },
}));
vi.mock('@/lib/properties/save-property', () => ({ saveProperty: m.save }));
vi.mock('@/lib/services/geocoding/forward-geocode', () => ({
  resolveAddressCoordinates: async () => null,
}));
vi.mock('@/lib/validation/validator', () => ({
  validateRequest: async () => ({
    data: { address: 'Example Road', property_type: 'house' },
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
import { POST as createProperty } from '@/app/api/properties/route';
import { GET as featureAccess } from '@/app/api/subscriptions/feature-access/route';
import { POST as putCertificate } from '@/app/api/properties/[id]/compliance/route';
import { POST as putPhoto } from '@/app/api/properties/[id]/room-photos/route';
import { POST as addContact } from '@/app/api/landlord/contacts/route';
import { getAgencyOwnerIds } from '@/lib/services/property-team/property-plan';
import { PropertyTeamService } from '@/lib/services/property-team/PropertyTeamService';
import { getEffectiveHomeownerTier } from '@/lib/subscription/early-access';
const context = { params: Promise.resolve({ id: 'property' }) };
const request = () =>
  new NextRequest('https://example.invalid/api/properties', {
    method: 'POST',
    body: JSON.stringify({ property_id: 'property', name: 'Tenant' }),
  });
const active = (
  plan_type: string,
  status = 'active',
  current_period_end: string | null = '2099-01-01'
) => ({ plan_type, status, current_period_end });
beforeEach(() => {
  vi.clearAllMocks();
  m.actor = 'owner';
  m.role = 'homeowner';
  m.count = 0;
  m.deleted = m.founder = false;
  m.subscription = null;
  m.errorTable = '';
  m.save.mockResolvedValue({ id: 'new-property' });
});
it.each([
  ['free', 1],
  ['landlord', 25],
] as const)(
  'checks the %s limit on owned properties before saving',
  async (plan, limit) => {
    if (plan === 'landlord') m.subscription = active(plan);
    m.count = limit;
    const response = await createProperty(request(), context);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ limit, current: limit });
    expect(m.filters).toHaveBeenCalledWith('properties', 'owner_id', 'owner');
    expect(m.save).not.toHaveBeenCalled();
    m.count = limit - 1;
    expect((await createProperty(request(), context)).status).toBe(200);
    expect(m.save).toHaveBeenCalledOnce();
  }
);
it('fails closed on a missing or failed count and handles a concurrent database limit rejection', async () => {
  m.count = null;
  await expect(createProperty(request(), context)).rejects.toMatchObject({
    statusCode: 500,
  });
  m.count = 0;
  m.errorTable = 'properties';
  await expect(createProperty(request(), context)).rejects.toMatchObject({
    statusCode: 500,
  });
  expect(m.save).not.toHaveBeenCalled();
  m.errorTable = '';
  m.save.mockRejectedValueOnce({ code: 'PPL01' });
  expect((await createProperty(request(), context)).status).toBe(403);
});
it.each(['profiles', 'early_access_grants', 'homeowner_subscriptions'])(
  'fails closed if %s cannot be checked',
  async (table) => {
    m.errorTable = table;
    await expect(createProperty(request(), context)).rejects.toMatchObject({
      statusCode: 500,
    });
    expect(m.save).not.toHaveBeenCalled();
  }
);
it.each(['founder', 'active', 'trial'])(
  'covers staff and unlimited owned properties via the owner’s %s access',
  async (state) => {
    m.founder = state === 'founder';
    if (!m.founder) m.subscription = active('agency', state);
    m.count = 250;
    expect((await createProperty(request(), context)).status).toBe(200);
    expect(await PropertyTeamService.getRole('staff', 'property')).toBe(
      'manager'
    );
    expect(m.filters).not.toHaveBeenCalledWith(
      'homeowner_subscriptions',
      'homeowner_id',
      'staff'
    );
    expect(await getAgencyOwnerIds(['owner', 'owner'])).toEqual(
      new Set(['owner'])
    );
  }
);
it.each([
  ['trial', '2000-01-01'],
  ['trial', null],
  ['active', '2000-01-01'],
  ['past_due', '2099-01-01'],
  ['canceled', '2099-01-01'],
  ['unpaid', '2099-01-01'],
] as const)(
  'does not restore historical Agency rights for the latest %s row ending %s',
  async (status, end) => {
    m.subscription = active('agency', status, end);
    expect(await PropertyTeamService.getRole('staff', 'property')).toBeNull();
    expect(await PropertyTeamService.getRole('owner', 'property')).toBe(
      'owner'
    );
    expect(m.order.mock.calls).toEqual([
      ['created_at', { ascending: false }],
      ['id', { ascending: false }],
    ]);
  }
);
it('preserves legacy active rows, and rejects deleted and non-homeowner owners even with grants', async () => {
  m.subscription = active('landlord', 'active', null);
  expect(await getEffectiveHomeownerTier('owner')).toBe('landlord');
  m.founder = true;
  m.deleted = true;
  expect(await getAgencyOwnerIds(['owner'])).toEqual(new Set());
  m.deleted = false;
  m.role = 'contractor';
  expect(await getAgencyOwnerIds(['owner'])).toEqual(new Set());
});
it('blocks new paid records before writing under a free plan', async () => {
  await expect(putCertificate(request(), context)).rejects.toMatchObject({
    statusCode: 402,
  });
  await expect(putPhoto(request(), context)).rejects.toMatchObject({
    statusCode: 402,
  });
  await expect(addContact(request(), context)).rejects.toMatchObject({
    statusCode: 402,
  });
});
it('keeps the web plan in sync with property permissions without giving staff personal Agency benefits', async () => {
  m.subscription = active('agency', 'canceled');
  const personalPlan = async () =>
    (await featureAccess(request(), context)).json();
  expect(await personalPlan()).toMatchObject({
    tier: 'free',
    status: 'canceled',
    earlyAccess: false,
  });
  m.subscription = active('agency', 'trial');
  expect(await personalPlan()).toMatchObject({
    tier: 'agency',
    status: 'trial',
  });
  m.actor = 'staff';
  m.subscription = null;
  expect(await personalPlan()).toMatchObject({ tier: 'free', status: 'free' });
  expect(m.filters).toHaveBeenCalledWith(
    'homeowner_subscriptions',
    'homeowner_id',
    'staff'
  );
});
