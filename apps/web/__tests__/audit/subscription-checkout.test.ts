import { beforeEach, expect, it, vi } from 'vitest';
import { checkoutDetails } from '@/lib/services/subscription/checkout-details';
import { GET } from '@/app/api/subscriptions/checkout/route';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  eq: vi.fn(),
  from: vi.fn(),
  maybeSingle: vi.fn(),
  retrieve: vi.fn(),
  price: vi.fn(),
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: m.from },
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, fn: unknown) => fn,
}));
vi.mock('@/lib/stripe', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/stripe')>()),
  stripe: {
    subscriptions: { retrieve: m.retrieve },
    prices: { retrieve: m.price },
  },
}));

const user = { role: 'contractor', id: 'u' };
const ref = '01234567-0000-4000-8000-000000000000';
const price = {
  id: 'price_1',
  unit_amount: 29000,
  currency: 'gbp',
  recurring: { interval: 'year', interval_count: 1 },
};
const invoice = {
  id: 'in_live_fixture',
  confirmation_secret: { client_secret: 'test_secret' },
  status: 'open',
  customer: 'cus_owner',
  parent: { subscription_details: { subscription: 'sub_test' } },
  amount_remaining: 29000,
  currency: 'gbp',
  total_taxes: [{ amount: 200 }],
  lines: {
    data: [
      {
        pricing: { price_details: { price: 'price_1' } },
        amount: 29000,
        period: { end: 2051222400 },
      },
    ],
  },
};
const subscription = {
  id: 'sub_test',
  status: 'incomplete',
  customer: 'cus_owner',
  metadata: { contractorId: 'u' },
  latest_invoice: invoice,
  items: { data: [{ price, quantity: 1 }] },
};
beforeEach(() => {
  vi.resetAllMocks();
  const chain = { select: () => chain, eq: m.eq, maybeSingle: m.maybeSingle };
  m.from.mockReturnValue(chain);
  m.eq.mockReturnValue(chain);
  m.maybeSingle.mockResolvedValue({
    data: {
      stripe_subscription_id: 'sub_test',
      stripe_customer_id: 'cus_owner',
    },
  });
  m.retrieve.mockResolvedValue(subscription);
});
it('returns verified renewal and payable amounts privately', async () => {
  const response = await GET(
    new NextRequest(
      'https://example.test/api/subscriptions/checkout?ref=' +
        ref +
        '&plan=business'
    ),
    { user } as never
  );
  expect(response.headers.get('Cache-Control')).toContain('private, no-store');
  expect(await response.json()).toMatchObject({
    plan: 'Professional',
    interval: 'year',
    recurringPence: 29000,
    duePence: 29000,
    taxPence: 200,
    renewsAt: 2051222400,
  });
  expect(m.eq).toHaveBeenCalledWith('contractor_id', 'u');
  expect(m.eq).toHaveBeenCalledWith('id', ref);
});
it('does not fetch provider data for another account', async () => {
  m.maybeSingle.mockResolvedValue({ data: null });
  await expect(checkoutDetails(user, ref)).rejects.toThrow(
    'Checkout unavailable'
  );
  expect(m.retrieve).not.toHaveBeenCalled();
});
it('validates homeowner pricing and ownership separately', async () => {
  m.retrieve.mockResolvedValue({
    ...subscription,
    metadata: { userId: 'u' },
    items: { data: [{ price: { ...price, unit_amount: 24900 }, quantity: 1 }] },
    latest_invoice: { ...invoice, amount_remaining: 24900 },
  });
  expect(
    await checkoutDetails({ role: 'homeowner', id: 'u' }, ref)
  ).toMatchObject({ plan: 'Landlord', recurringPence: 24900 });
  expect(m.eq).toHaveBeenCalledWith('homeowner_id', 'u');
});
it.each([
  { customer: 'other' },
  { metadata: { contractorId: 'other' } },
  { status: 'canceled' },
  { cancel_at_period_end: true },
  { latest_invoice: { ...invoice, status: 'paid' } },
  { latest_invoice: { ...invoice, customer: 'cus_other' } },
  { latest_invoice: { ...invoice, parent: null } },
  { latest_invoice: { ...invoice, lines: { data: [] } } },
  { items: { data: [{ price: { ...price, unit_amount: 42 }, quantity: 1 }] } },
  {
    pending_update: {
      expires_at: 1,
      subscription_items: [{ price: 'price_2' }],
    },
  },
])('rejects stale or mismatched provider data %#', async (change) => {
  m.retrieve.mockResolvedValue({ ...subscription, ...change });
  await expect(checkoutDetails(user, ref)).rejects.toThrow(
    'no longer available'
  );
});
it('uses the pending plan independently of the adjustment on the invoice', async () => {
  m.price.mockResolvedValue({ ...price, unit_amount: 99000, id: 'price_2' });
  m.retrieve.mockResolvedValue({
    ...subscription,
    status: 'active',
    pending_update: {
      expires_at: 2051222400,
      subscription_items: [{ price: 'price_2' }],
    },
    latest_invoice: {
      ...invoice,
      amount_remaining: 800,
      lines: {
        data: [
          {
            ...invoice.lines.data[0],
            pricing: { price_details: { price: 'price_2' } },
          },
        ],
      },
    },
  });
  expect(await checkoutDetails(user, ref)).toMatchObject({
    plan: 'Business',
    adjustment: true,
    duePence: 800,
    recurringPence: 99000,
  });
});
