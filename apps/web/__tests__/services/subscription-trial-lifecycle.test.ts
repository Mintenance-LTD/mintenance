import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as status } from '@/app/api/subscriptions/status/route';
import { GET as access } from '@/app/api/subscriptions/feature-access/route';
import { POST as cancel } from '@/app/api/subscriptions/cancel/route';
import {
  checkPortfolioModeAccess,
  checkSubscriptionLimits,
} from '@/lib/middleware/subscription-check';
import { getEffectiveHomeownerTier } from '@/lib/subscription/early-access';
import { TrialService } from '@/lib/services/subscription/TrialService';

const m = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  retrieve: vi.fn(),
  update: vi.fn(),
  cancel: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ getCurrentUserFromCookies: vi.fn() }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, fn: unknown) => fn,
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: m.from, rpc: m.rpc },
}));
vi.mock('@/lib/stripe', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/stripe')>()),
  stripe: {
    subscriptions: { retrieve: m.retrieve, update: m.update, cancel: m.cancel },
  },
}));
const now = Date.parse('2027-01-01T10:00:00Z');
const end = now + 30 * 86_400_000;
const owner = 'owner';
const cases = [
  { role: 'homeowner', plan: 'landlord', amount: 2499, founder: 'agency' },
  {
    role: 'contractor',
    plan: 'professional',
    amount: 2900,
    founder: 'enterprise',
  },
] as const;

describe.each(cases)(
  'Stripe trial for $role',
  ({ role, plan, amount, founder }) => {
    const user = { id: owner, role };
    const trial = {
      id: 'sub_1',
      customer: 'cus_1',
      status: 'trialing',
      trial_start: now / 1000,
      trial_end: end / 1000,
      metadata: { userId: owner, contractorId: owner, dbSubscriptionId: 'ref' },
      items: {
        data: [
          {
            quantity: 1,
            price: {
              id: 'price_1',
              currency: 'gbp',
              unit_amount: amount,
              recurring: { interval: 'month', interval_count: 1 },
            },
          },
        ],
      },
    };
    let row: Record<string, unknown>;
    let grant: null | typeof user;
    async function request(handler: typeof status, body?: object) {
      const response = await handler(
        new NextRequest(
          'https://example.test/api/subscriptions',
          body ? { method: 'POST', body: JSON.stringify(body) } : {}
        ),
        { user } as never
      );
      return response.json();
    }
    beforeEach(() => {
      vi.clearAllMocks();
      vi.useFakeTimers();
      vi.setSystemTime(now);
      vi.stubEnv('PORTFOLIO_MODE_OPEN_BETA', 'true'); // Retired beta flag cannot extend a trial.
      grant = null;
      row = {
        id: 'ref',
        plan_type: plan,
        status: 'trial',
        amount: amount / 100,
        currency: 'gbp',
        stripe_customer_id: 'cus_1',
        stripe_subscription_id: 'sub_1',
        current_period_start: new Date(now).toISOString(),
        current_period_end: new Date(end).toISOString(),
        cancel_at_period_end: false,
      };
      m.from.mockImplementation((table: string) => {
        const data: Record<string, unknown> = {
          profiles: { ...user, subscription_status: 'trialing' },
          early_access_grants: grant,
          [role + '_subscriptions']: row,
          subscription_features: { advanced_analytics: true },
        };
        const q: Record<string, unknown> = {};
        let found = data[table];
        for (const key of ['select', 'eq', 'order', 'limit']) q[key] = () => q;
        q.in = (_: string, states: string[]) => {
          if (!states.includes(String(row.status))) found = null;
          return q;
        };
        q.gte = async () => ({ data: [], error: null });
        q.single = q.maybeSingle = async () => ({ data: found, error: null });
        return q;
      });
      m.retrieve.mockResolvedValue(trial);
      m.update.mockResolvedValue({ ...trial, cancel_at_period_end: true });
      m.cancel.mockResolvedValue({ ...trial, status: 'canceled' });
      m.rpc.mockImplementation(async (_: string, args: { p_state: object }) => {
        row = { ...row, ...args.p_state };
        return { data: { current: true, id: 'ref' }, error: null };
      });
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    });
    it('keeps benefits through the exact scheduled end, without starting a second clock', async () => {
      expect(await request(status)).toMatchObject({
        requiresSubscription: false,
        trial: {
          daysRemaining: 30,
          isTrialActive: true,
          trialEndsAt: new Date(end).toISOString(),
        },
        subscription: { status: 'trial', planType: plan },
      });
      expect(await request(cancel, {})).toMatchObject({ success: true });
      expect(m.update).toHaveBeenCalledWith('sub_1', {
        cancel_at_period_end: true,
      });
      expect(m.rpc).toHaveBeenCalledWith(
        'sync_' + role + '_subscription',
        expect.objectContaining({
          p_state: expect.objectContaining({
            status: 'trial',
            cancel_at_period_end: true,
            current_period_end: new Date(end).toISOString(),
          }),
        })
      );
      expect(m.cancel).not.toHaveBeenCalled();
      vi.setSystemTime(end - 1);
      expect(await request(access)).toMatchObject({
        tier: plan,
        status: 'trial',
      });
      if (role === 'contractor') {
        expect(await request(status)).toMatchObject({
          effectiveTier: plan,
          platformFeeRate: 0.08,
        });
        expect(await TrialService.getTrialStatus(owner)).toMatchObject({
          daysRemaining: 1,
        });
        expect(
          (await checkSubscriptionLimits(owner, 'view_analytics')).allowed
        ).toBe(true);
      } else {
        expect(await getEffectiveHomeownerTier(owner)).toBe(plan);
        expect((await checkPortfolioModeAccess(owner)).allowed).toBe(true);
      }
      vi.setSystemTime(end);
      expect(await request(access)).toMatchObject({
        tier: role === 'contractor' ? 'basic' : 'free',
        status: 'expired',
      });
      expect(await request(status)).toMatchObject({
        requiresSubscription: true,
        subscription: { status: 'expired' },
      });
      if (role === 'contractor') {
        expect(await request(status)).toMatchObject({
          effectiveTier: 'basic',
          platformFeeRate: 0.12,
        });
        expect(
          (await checkSubscriptionLimits(owner, 'view_analytics')).allowed
        ).toBe(false);
      } else {
        expect(await getEffectiveHomeownerTier(owner)).toBe('free');
        expect((await checkPortfolioModeAccess(owner)).allowed).toBe(false);
      }
    });
    it('honours immediate cancellation', async () => {
      await request(cancel, { cancelAtPeriodEnd: false });
      expect(m.cancel).toHaveBeenCalledWith('sub_1');
      expect(await request(access)).toMatchObject({
        tier: role === 'contractor' ? 'basic' : 'free',
      });
    });
    it('keeps a failed renewal visible for cancellation without extending benefits', async () => {
      row.status = 'past_due';
      expect(await request(status)).toMatchObject({
        subscription: { status: 'past_due' },
        trial: null,
      });
      expect(await request(access)).toMatchObject({
        status: 'past_due',
        tier: role === 'contractor' ? 'basic' : 'free',
      });
      row.status = 'active';
      expect(await request(access)).toMatchObject({
        tier: plan,
        status: 'active',
      });
    });
    it('preserves membership across a change of customer role', async () => {
      grant = {
        id: owner,
        role: role === 'homeowner' ? 'contractor' : 'homeowner',
      };
      expect(await request(access)).toMatchObject({
        tier: founder,
        status: 'active',
        earlyAccess: true,
      });
      expect(await request(status)).toMatchObject({
        requiresSubscription: false,
        trial: null,
        earlyAccess: { eligible: true },
      });
    });
    it('preserves grants after early enrollment closes', async () => {
      vi.stubEnv('EARLY_ACCESS_ENABLED', 'false');
      grant = user;
      expect(await request(access)).toMatchObject({
        tier: founder,
        status: 'active',
        earlyAccess: true,
      });
      expect(await request(status)).toMatchObject({
        requiresSubscription: false,
        trial: null,
        earlyAccess: { eligible: true },
      });
    });
  }
);
