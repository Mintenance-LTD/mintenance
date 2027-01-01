import { beforeEach, describe, expect, it, vi } from 'vitest';
import type Stripe from 'stripe';
import {
  reserveTrial,
  startTrialCheckout,
  TRIAL_FLOW,
  type TrialReservation,
} from '@/lib/services/subscription/trial-checkout';
import {
  verifyTrialSession,
  ensureTrialLinked,
} from '@/lib/services/subscription/trial-fulfillment';

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  create: vi.fn(),
  retrieve: vi.fn(),
  list: vi.fn(),
  expire: vi.fn(),
  subscriptions: vi.fn(),
  getSubscription: vi.fn(),
  getCustomer: vi.fn(),
  price: vi.fn(),
  home: vi.fn(),
  trade: vi.fn(),
  save: vi.fn(),
}));
vi.mock('@/lib/stripe', () => ({
  stripe: {
    checkout: {
      sessions: {
        create: m.create,
        retrieve: m.retrieve,
        expire: m.expire,
        list: m.list,
      },
    },
    subscriptions: { list: m.subscriptions, retrieve: m.getSubscription },
    customers: { retrieve: m.getCustomer },
  },
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { rpc: m.rpc, from: m.from },
}));
vi.mock('@/lib/env', () => ({
  getAppUrl: () => 'https://www.mintenance.co.uk/',
}));
vi.mock('@/lib/services/subscription/HomeownerSubscriptionService', () => ({
  HomeownerSubscriptionService: {
    recurringPrice: async (...args: unknown[]) => ({
      id: await m.price(...args),
    }),
  },
}));
vi.mock('@/lib/services/subscription/contractor-checkout', () => ({
  contractorPrice: m.price,
}));
vi.mock('@/lib/services/subscription/homeowner-provider-state', () => ({
  syncHomeownerProviderState: m.home,
}));
vi.mock('@/lib/services/subscription/contractor-provider-state', () => ({
  syncContractorProviderState: m.trade,
}));

const start = Math.floor(Date.now() / 1000);
const end = start + 30 * 86400;
const id = '02e31122-1234-41ad-8c8f-1234567890ab';
const owner = { id: 'user', role: 'homeowner' };
const sessionId = 'cs_test_checkout';
const reservation: TrialReservation = {
  id,
  user_id: 'user',
  role: 'homeowner',
  plan_type: 'agency',
  billing_cycle: 'monthly',
  created_at: new Date().toISOString(),
  price_id: null,
  session_id: null,
  subscription_id: null,
  customer_id: null,
};
const linked = {
  ...reservation,
  customer_id: 'cus',
  price_id: 'price',
  session_id: sessionId,
};
const metadata = {
  userId: 'user',
  userRole: 'homeowner',
  dbSubscriptionId: id,
  planType: 'agency',
  flow: TRIAL_FLOW,
};
const open = {
  id: sessionId,
  status: 'open',
  url: 'https://checkout.stripe.com/c/pay/cs_test_checkout',
  customer: 'cus',
  client_reference_id: id,
  metadata,
  mode: 'subscription',
};
const complete = {
  ...open,
  status: 'complete',
  payment_status: 'no_payment_required',
  amount_total: 0,
  subscription: 'sub_1',
  payment_method_collection: 'always',
};
const subscription = {
  id: 'sub_1',
  customer: 'cus',
  status: 'trialing',
  trial_start: start,
  trial_end: end,
  metadata,
  default_payment_method: 'pm',
  collection_method: 'charge_automatically',
  items: {
    data: [
      {
        quantity: 1,
        price: {
          id: 'price',
          currency: 'gbp',
          recurring: { interval: 'month', interval_count: 1 },
        },
      },
    ],
  },
};
const run = () => verifyTrialSession(sessionId, owner);

function db(row: TrialReservation | null) {
  const q = {
    eq: vi.fn(),
    update: m.save,
    delete: vi.fn(),
    is: vi.fn(),
    select: vi.fn(),
    single: vi.fn(),
    maybeSingle: vi.fn(),
  };
  for (const method of [q.eq, q.select, q.update, q.delete, q.is])
    method.mockReturnValue(q);
  q.single.mockResolvedValue({ data: row });
  q.maybeSingle.mockResolvedValue({ data: row });
  m.from.mockReturnValue(q);
  return q;
}
beforeEach(() => {
  vi.resetAllMocks();
  db(linked);
  m.rpc.mockResolvedValue({ data: { kind: 'trial', reservation } });
  m.subscriptions.mockResolvedValue({ data: [], has_more: false });
  m.price.mockResolvedValue('price');
  m.create.mockResolvedValue(open);
  m.retrieve.mockResolvedValue(complete);
  m.getSubscription.mockResolvedValue(subscription);
  m.getCustomer.mockResolvedValue({
    id: 'cus',
    invoice_settings: { default_payment_method: null },
  });
  m.home.mockResolvedValue({ status: 'trial', isCurrent: true });
  m.trade.mockResolvedValue({ status: 'trial', isCurrent: true });
});
describe('first paid plan', () => {
  it.each(['founder', 'incomplete', 'unrecognised'])(
    'blocks %s before Stripe',
    async (kind) => {
      m.rpc.mockResolvedValue({ data: { kind } });
      await expect(
        reserveTrial('user', 'homeowner', 'agency', 'monthly', true)
      ).rejects.toThrow();
      expect(m.create).not.toHaveBeenCalled();
    }
  );
  it('fails closed on a database error', async () => {
    m.rpc.mockResolvedValue({ error: { message: 'unavailable' } });
    await expect(
      reserveTrial('user', 'homeowner', 'agency', 'monthly', true)
    ).rejects.toThrow(/eligibility/);
  });
  it('does not silently charge an old client', async () => {
    await expect(
      reserveTrial('user', 'homeowner', 'agency', 'monthly', false)
    ).rejects.toThrow(/update/);
  });
  it('keeps the existing change flow for a previous subscriber', async () => {
    m.rpc.mockResolvedValue({ data: { kind: 'standard' } });
    expect(
      await reserveTrial('user', 'homeowner', 'agency', 'monthly', true)
    ).toBeNull();
  });
  for (const plan of [
    'agency',
    'landlord',
    'professional',
    'enterprise',
  ] as const) {
    for (const cycle of ['monthly', 'yearly'] as const) {
      it(
        'reserves one hosted ' + plan + ' ' + cycle + ' trial and no access',
        async () => {
          const role =
            plan === 'agency' || plan === 'landlord'
              ? 'homeowner'
              : 'contractor';
          const row = {
            ...reservation,
            role,
            plan_type: plan,
            billing_cycle: cycle,
          } as TrialReservation;
          const result = await startTrialCheckout(row, 'cus', plan, cycle);
          expect(result.trialSessionId).toBe(sessionId);
          expect(m.price).toHaveBeenCalledWith(plan, cycle);
          expect(m.create).toHaveBeenCalledWith(
            expect.objectContaining({
              customer: 'cus',
              payment_method_collection: 'always',
              mode: 'subscription',
              line_items: [{ price: 'price', quantity: 1 }],
              client_reference_id: id,
              subscription_data: expect.objectContaining({
                trial_period_days: 30,
                trial_settings: {
                  end_behavior: { missing_payment_method: 'cancel' },
                },
                metadata: expect.objectContaining({
                  userId: 'user',
                  userRole: role,
                  planType: plan,
                  billingCycle: cycle,
                  dbSubscriptionId: id,
                }),
              }),
              success_url:
                'https://www.mintenance.co.uk/subscription/trial-return?session_id={CHECKOUT_SESSION_ID}',
            }),
            { idempotencyKey: 'mintenance_trial_' + id }
          );
          expect(m.save).toHaveBeenCalledWith({
            customer_id: 'cus',
            session_id: sessionId,
            price_id: 'price',
          });
          expect(m.home).not.toHaveBeenCalled();
          expect(m.trade).not.toHaveBeenCalled();
        }
      );
    }
  }
  it('will not create another checkout for Stripe billing history', async () => {
    m.subscriptions.mockResolvedValue({ data: [{ status: 'canceled' }] });
    await expect(
      startTrialCheckout(reservation, 'cus', 'agency', 'monthly')
    ).rejects.toThrow();
    expect(m.create).not.toHaveBeenCalled();
  });
  it('resumes an open checkout rather than creating a second session', async () => {
    m.retrieve.mockResolvedValue(open);
    expect(
      (await startTrialCheckout(linked, 'cus', 'agency', 'monthly'))
        .trialSessionId
    ).toBe(sessionId);
    expect(m.create).not.toHaveBeenCalled();
  });
  it('expires the old plan before offering another', async () => {
    m.retrieve.mockResolvedValue(open);
    m.expire.mockResolvedValue({ status: 'expired' });
    m.rpc.mockResolvedValue({
      data: {
        kind: 'trial',
        reservation: { ...reservation, id: 'ffedbeef', plan_type: 'landlord' },
      },
    });
    await startTrialCheckout(linked, 'cus', 'landlord', 'monthly');
    expect(m.expire).toHaveBeenCalledWith(sessionId);
    expect(m.create).toHaveBeenCalledOnce();
  });
});
describe('verified access', () => {
  it('checks authenticated owner before calling Stripe', async () => {
    db(null);
    await expect(run()).rejects.toThrow(/not found/);
    expect(m.retrieve).not.toHaveBeenCalled();
  });
  it.each(['open', 'expired'])(
    'leaves %s checkout unconsumed',
    async (status) => {
      m.retrieve.mockResolvedValue({ ...open, status });
      expect(await run()).toEqual({ active: false, status, trialEnd: null });
      expect(m.rpc).not.toHaveBeenCalled();
    }
  );
  it.each([
    { customer: 'wrong' },
    { amount_total: 2499 },
    { payment_status: 'unpaid' },
    { client_reference_id: 'wrong' },
    { payment_method_collection: 'if_required' },
  ])('rejects mismatched checkout %o', async (diff) => {
    m.retrieve.mockResolvedValue({ ...complete, ...diff });
    await expect(run()).rejects.toThrow();
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it.each([
    { default_payment_method: null },
    { pending_setup_intent: 'pending' },
    { customer: 'other' },
    { trial_end: end - 86400 },
    { collection_method: 'send_invoice' },
    { metadata: { ...metadata, planType: 'landlord' } },
  ])('rejects invalid subscription %o', async (diff) => {
    m.getSubscription.mockResolvedValue({ ...subscription, ...diff });
    await expect(run()).rejects.toThrow();
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it('accepts a verified invoice default inherited from the same Stripe customer', async () => {
    m.getSubscription.mockResolvedValue({
      ...subscription,
      default_payment_method: null,
    });
    m.getCustomer.mockResolvedValue({
      id: 'cus',
      invoice_settings: { default_payment_method: 'pm_customer' },
    });
    expect(await run()).toMatchObject({ active: true, trialEnd: end });
    expect(m.getCustomer).toHaveBeenCalledWith('cus');
    expect(m.rpc).toHaveBeenCalledOnce();
  });
  it.each([
    { id: 'other', invoice_settings: { default_payment_method: 'pm_other' } },
    { id: 'cus', deleted: true },
  ])(
    'cannot inherit a payment method from an unrelated or deleted customer',
    async (customer) => {
      m.getSubscription.mockResolvedValue({
        ...subscription,
        default_payment_method: null,
      });
      m.getCustomer.mockResolvedValue(customer);
      await expect(run()).rejects.toThrow(/missing payment method/);
      expect(m.rpc).not.toHaveBeenCalled();
    }
  );
  it('persists the verified link before applying membership', async () => {
    expect(await run()).toEqual({
      active: true,
      status: 'complete',
      trialEnd: end,
    });
    expect(m.rpc).toHaveBeenCalledWith(
      'link_subscription_trial',
      expect.objectContaining({
        p_user: 'user',
        p_session: sessionId,
        p_subscription: 'sub_1',
        p_price: 'price',
      })
    );
    expect(m.home).toHaveBeenCalledWith(subscription, 'user');
    expect(m.getCustomer).not.toHaveBeenCalled();
    expect(m.trade).not.toHaveBeenCalled();
  });
  it('handles the subscription webhook arriving first', async () => {
    await ensureTrialLinked(subscription as unknown as Stripe.Subscription);
    expect(m.home).toHaveBeenCalledOnce();
  });
  it('uses the contractor grant path on a completed Business trial', async () => {
    db({ ...linked, role: 'contractor', plan_type: 'enterprise' });
    m.getSubscription.mockResolvedValue({
      ...subscription,
      metadata: {
        ...metadata,
        userRole: 'contractor',
        contractorId: 'user',
        planType: 'enterprise',
      },
    });
    expect(
      (await verifyTrialSession(sessionId, { id: 'user', role: 'contractor' }))
        .active
    ).toBe(true);
    expect(m.trade).toHaveBeenCalledOnce();
    expect(m.home).not.toHaveBeenCalled();
  });
  it('does not revive a canceled trial or spend another trial on a replay', async () => {
    db({ ...linked, subscription_id: 'sub_1' });
    m.home.mockResolvedValue({ status: 'canceled', isCurrent: false });
    expect(await run()).toEqual({
      active: false,
      status: 'complete',
      trialEnd: null,
    });
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it('omits the renewal promise if the trial was canceled at period end', async () => {
    db({ ...linked, subscription_id: 'sub_1' });
    m.getSubscription.mockResolvedValue({
      ...subscription,
      cancel_at_period_end: true,
    });
    expect(await run()).toEqual({
      active: true,
      status: 'complete',
      trialEnd: null,
    });
  });
  it('does not show success when recording the subscription failed', async () => {
    m.rpc.mockResolvedValue({ error: { message: 'db unavailable' } });
    await expect(run()).rejects.toThrow(/link/);
    expect(m.home).not.toHaveBeenCalled();
  });
});
