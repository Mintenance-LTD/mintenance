// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as setDefault } from '@/app/api/payments/set-default/route';
import { POST as addMethod } from '@/app/api/payments/add-method/route';
import { PATCH as patchMethod } from '@/app/api/payments/payment-methods/[id]/route';
import { TRIAL_FLOW } from '@/lib/services/subscription/trial-checkout';

const mock = vi.hoisted(() => ({
  from: vi.fn(),
  retrieve: vi.fn(),
  attach: vi.fn(),
  changeCustomer: vi.fn(),
  getSub: vi.fn(),
  changeSub: vi.fn(),
  detach: vi.fn(),
  pay: vi.fn(),
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, fn: unknown) => fn,
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: mock.from },
}));
vi.mock('@/lib/validation/validator', () => ({
  validateRequest: async (req: Request) => ({ data: await req.json() }),
}));
vi.mock('@/lib/stripe', () => ({
  stripe: {
    subscriptions: { retrieve: mock.getSub, update: mock.changeSub },
    customers: { update: mock.changeCustomer },
    paymentMethods: {
      retrieve: mock.retrieve,
      attach: mock.attach,
      detach: mock.detach,
    },
    invoices: { pay: mock.pay },
  },
}));

describe.each(['homeowner', 'contractor'])(
  'default payment method for %s',
  (role) => {
    const user = { role, id: 'owner' };
    const customer = 'cus_owner';
    const pm = 'pm_new';
    const owned = {
      id: 'sub_linked',
      customer,
      collection_method: 'charge_automatically',
      status: 'trialing',
      default_payment_method: 'pm_old',
      metadata: {
        flow: TRIAL_FLOW,
        userId: user.id,
        userRole: user.role,
        dbSubscriptionId: 'ref',
        [role + 'Id']: user.id,
      },
    };
    let tables: Record<string, Record<string, unknown> | null>;
    function send(handler = setDefault, setAsDefault = true) {
      return handler(
        new NextRequest('https://example.test/api/payments', {
          method: handler === patchMethod ? 'PATCH' : 'POST',
          body: JSON.stringify({ paymentMethodId: pm, setAsDefault }),
        }),
        { user, params: { id: pm } } as never
      );
    }
    beforeEach(() => {
      vi.resetAllMocks();
      tables = {
        profiles: {
          id: user.id,
          stripe_customer_id: customer,
          email: 'owner@example.test',
        },
        payment_methods: { user_id: user.id },
        subscription_trials: {
          user_id: user.id,
          role,
          id: 'ref',
          customer_id: customer,
          subscription_id: owned.id,
        },
        [role + '_subscriptions']: {
          id: 'ref',
          status: 'trial',
          stripe_subscription_id: owned.id,
          stripe_customer_id: customer,
        },
      };
      mock.from.mockImplementation((table: string) => {
        const q: Record<string, unknown> = {};
        for (const field of ['select', 'eq', 'update', 'order', 'limit'])
          q[field] = () => q;
        q.single = q.maybeSingle = async () => ({
          data: tables[table],
          error: null,
        });
        return q;
      });
      mock.retrieve.mockResolvedValue({ customer, id: pm });
      mock.attach.mockResolvedValue({ customer, id: pm, type: 'card' });
      mock.getSub.mockResolvedValue(owned);
    });
    it.each([
      ['POST default', setDefault],
      ['PATCH existing', patchMethod],
      ['attach as default', addMethod],
    ] as const)(
      'aligns an explicit trial override via %s',
      async (_, handler) => {
        const response = await send(handler);
        expect(response.status).toBe(200);
        expect(mock.changeCustomer).toHaveBeenCalledExactlyOnceWith(customer, {
          invoice_settings: { default_payment_method: pm },
        });
        expect(mock.changeSub).toHaveBeenCalledExactlyOnceWith(owned.id, {
          default_payment_method: pm,
          proration_behavior: 'none',
        });
        expect(mock.pay).not.toHaveBeenCalled();
        expect(mock.detach).not.toHaveBeenCalled();
      }
    );
    it('only attaches when no default is requested', async () => {
      await send(addMethod, false);
      expect(mock.attach).toHaveBeenCalledOnce();
      expect(mock.changeCustomer).not.toHaveBeenCalled();
      expect(mock.getSub).not.toHaveBeenCalled();
      expect(mock.changeSub).not.toHaveBeenCalled();
    });
    it('does not pin an inherited default', async () => {
      mock.getSub.mockResolvedValue({ ...owned, default_payment_method: null });
      await send();
      expect(mock.changeCustomer).toHaveBeenCalledOnce();
      expect(mock.changeSub).not.toHaveBeenCalled();
    });
    it.each(['active', 'past_due', 'unpaid'])(
      'allows card replacement after trial conversion to %s',
      async (status) => {
        tables[role + '_subscriptions']!.status = status;
        mock.getSub.mockResolvedValue({
          ...owned,
          status,
          customer: { id: customer },
          default_payment_method: { id: 'pm_old' },
        });
        await send();
        expect(mock.changeSub).toHaveBeenCalledOnce();
        expect(mock.pay).not.toHaveBeenCalled();
      }
    );
    it.each([
      { status: 'canceled' },
      { status: 'paused' },
      { cancel_at_period_end: true },
      { cancel_at: 1900000000 },
      { default_payment_method: pm },
      { collection_method: 'send_invoice' },
    ])('preserves existing renewal settings for %j', async (change) => {
      mock.getSub.mockResolvedValue({ ...owned, ...change });
      await send();
      expect(mock.changeCustomer).toHaveBeenCalledOnce();
      expect(mock.changeSub).not.toHaveBeenCalled();
    });
    it.each(['missing', 'superseded', 'pending', 'cancelled'])(
      'does not modify an unrelated or %s trial',
      async (state) => {
        if (state === 'missing') tables.subscription_trials = null;
        if (state === 'pending')
          tables.subscription_trials!.subscription_id = null;
        if (state === 'superseded')
          tables[role + '_subscriptions']!.id = 'other';
        if (state === 'cancelled')
          tables[role + '_subscriptions']!.status = 'canceled';
        await send();
        expect(mock.getSub).not.toHaveBeenCalled();
        expect(mock.changeSub).not.toHaveBeenCalled();
        expect(mock.changeCustomer).toHaveBeenCalledOnce();
      }
    );
    it.each([
      { customer: 'wrong' },
      { metadata: { ...owned.metadata, userId: 'wrong' } },
      { metadata: { ...owned.metadata, dbSubscriptionId: 'wrong' } },
      { metadata: { ...owned.metadata, flow: 'wrong' } },
    ])('rejects inconsistent provider ownership %#', async (change) => {
      mock.getSub.mockResolvedValue({ ...owned, ...change });
      await expect(send()).rejects.toThrow('ownership mismatch');
      expect(mock.changeSub).not.toHaveBeenCalled();
      expect(mock.changeCustomer).not.toHaveBeenCalled();
    });
    it('rejects a payment method owned by another customer', async () => {
      mock.retrieve.mockResolvedValue({ customer: 'wrong' });
      expect((await send()).status).toBe(403);
      expect(mock.getSub).not.toHaveBeenCalled();
      expect(mock.changeCustomer).not.toHaveBeenCalled();
    });
    it('surfaces a partial failure and lets the user retry without paying invoices', async () => {
      mock.changeSub.mockRejectedValueOnce(new Error('provider offline'));
      await expect(send()).rejects.toThrow('provider offline');
      expect((await send()).status).toBe(200);
      expect(mock.changeSub).toHaveBeenCalledTimes(2);
      expect(mock.pay).not.toHaveBeenCalled();
      expect(mock.detach).not.toHaveBeenCalled();
    });
  }
);
