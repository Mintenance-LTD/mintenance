import { NextRequest } from 'next/server';
import { beforeEach, it, expect, vi } from 'vitest';
const m = vi.hoisted(() => ({
  create: vi.fn(),
  current: vi.fn(),
  change: vi.fn(),
  rpc: vi.fn(),
  from: vi.fn(),
  retrieve: vi.fn(),
  ephemeral: vi.fn(),
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    from: m.from,
    rpc: m.rpc,
  },
}));
vi.mock('@/lib/services/subscription/SubscriptionService', () => ({
  SubscriptionService: {
    getContractorSubscription: m.current,
    createStripeSubscription: m.create,
    updateSubscriptionPlan: m.change,
  },
}));
vi.mock('@/lib/services/subscription/HomeownerSubscriptionService', () => ({
  HomeownerSubscriptionService: {},
}));
vi.mock('@/lib/stripe', () => ({
  stripe: {
    subscriptions: { retrieve: m.retrieve },
    ephemeralKeys: { create: m.ephemeral },
  },
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_o: unknown, h: Function) => (r: Request) =>
    h(r, {
      user: {
        id: 'contractor',
        email: 'fixture@example.test',
        role: 'contractor',
      },
    }),
}));
vi.mock('@/lib/validation/validator', () => ({
  validateRequest: async (r: Request) => ({ data: await r.json() }),
}));
import { POST } from '@/app/api/subscriptions/create/route';
beforeEach(() => {
  vi.clearAllMocks();
  m.rpc.mockResolvedValue({ data: { kind: 'standard' }, error: null });
  m.current.mockResolvedValue(null);
  m.create.mockResolvedValue({
    subscriptionId: 'sub_new',
    clientSecret: 'fixture_secret',
  });
  m.ephemeral.mockResolvedValue({ secret: 'fixture_ephemeral' });
  m.from.mockImplementation((table: string) => {
    const q: any = {
      select: () => q,
      eq: () => q,
      single: async () => ({
        data:
          table === 'profiles'
            ? { stripe_customer_id: 'cus_owner' }
            : { id: 'reservation' },
        error: null,
      }),
    };
    return q;
  });
});
it.each(['monthly', 'yearly'])(
  'carries %s through the contractor endpoint and keeps PaymentSheet fields',
  async (billingCycle) => {
    const response = await POST(
      new NextRequest('http://localhost/api/subscriptions/create', {
        method: 'POST',
        body: JSON.stringify({ planType: 'professional', billingCycle }),
      }),
      {} as never
    );
    expect(m.create).toHaveBeenCalledWith(
      'contractor',
      'professional',
      'cus_owner',
      billingCycle
    );
    expect(await response.json()).toMatchObject({
      subscriptionId: 'reservation',
      requiresPayment: true,
      paymentSheet: { customerId: 'cus_owner' },
    });
  }
);
it('keeps Basic free without creating a checkout or consuming a trial', async () => {
  const response = await POST(
    new NextRequest('http://localhost/api/subscriptions/create', {
      method: 'POST',
      body: JSON.stringify({ planType: 'basic', trialCheckout: true }),
    }),
    {} as never
  );
  expect(await response.json()).toMatchObject({
    success: true,
    subscriptionId: null,
    requiresPayment: false,
  });
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.from).not.toHaveBeenCalled();
  expect(m.create).not.toHaveBeenCalled();
  expect(m.ephemeral).not.toHaveBeenCalled();
});
it.each([
  ['founder', true, /founding membership/],
  ['trial', false, /update the app/],
  ['incomplete', true, /contact support/],
] as const)(
  'protects a %s account from immediate billing',
  async (kind, supported, message) => {
    m.rpc.mockResolvedValue({
      data: { kind, reservation: { id: 'hold' } },
      error: null,
    });
    await expect(
      POST(
        new NextRequest('http://localhost/api/subscriptions/create', {
          method: 'POST',
          body: JSON.stringify({
            planType: 'professional',
            trialCheckout: supported,
          }),
        }),
        {} as never
      )
    ).rejects.toThrow(message);
    expect(m.from).not.toHaveBeenCalled();
    expect(m.create).not.toHaveBeenCalled();
    expect(m.change).not.toHaveBeenCalled();
    expect(m.ephemeral).not.toHaveBeenCalled();
  }
);
it('cannot cancel a paid subscription by subscribing to Basic', async () => {
  m.current.mockResolvedValue({
    planType: 'professional',
    stripeSubscriptionId: 'sub_paid',
  });
  await expect(
    POST(
      new NextRequest('http://localhost/api/subscriptions/create', {
        method: 'POST',
        body: JSON.stringify({ planType: 'basic' }),
      }),
      {} as never
    )
  ).rejects.toThrow(/Manage cancellation/);
  expect(m.create).not.toHaveBeenCalled();
  expect(m.change).not.toHaveBeenCalled();
});
it('only sends a local checkout reference to the web client for payment', async () => {
  const response = await POST(
    new NextRequest('http://localhost/api/subscriptions/create', {
      method: 'POST',
      headers: { 'x-checkout-client': 'web' },
      body: JSON.stringify({ planType: 'professional' }),
    }),
    {} as never
  );
  const data = await response.json();
  expect(data).toMatchObject({
    requiresPayment: true,
    subscriptionId: 'reservation',
  });
  expect(data).not.toHaveProperty('clientSecret');
  expect(data).not.toHaveProperty('paymentSheet');
  expect(m.ephemeral).not.toHaveBeenCalled();
  expect(response.headers.get('cache-control')).toContain('no-store');
});
it('allows a billing-cycle change on the same active plan', async () => {
  m.current.mockResolvedValue({
    planType: 'professional',
    id: 'row',
    stripeSubscriptionId: 'sub_existing',
  });
  m.retrieve.mockResolvedValue({
    id: 'sub_existing',
    status: 'active',
    customer: 'cus_owner',
    metadata: { contractorId: 'contractor' },
    items: { data: [{ price: { recurring: { interval: 'month' } } }] },
  });
  m.change.mockResolvedValue({
    subscriptionId: 'sub_existing',
    requiresPayment: false,
    clientSecret: null,
  });
  await POST(
    new NextRequest('http://localhost/api/subscriptions/create', {
      method: 'POST',
      body: JSON.stringify({
        planType: 'professional',
        billingCycle: 'yearly',
      }),
    }),
    {} as never
  );
  expect(m.change).toHaveBeenCalledWith(
    'contractor',
    'professional',
    'sub_existing',
    'yearly',
    undefined
  );
  expect(m.create).not.toHaveBeenCalled();
});
