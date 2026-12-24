import { NextRequest } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';

const { from, select, order } = vi.hoisted(() => ({
  from: vi.fn(),
  select: vi.fn(),
  order: vi.fn(),
}));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: { from } }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (config: { auth: boolean }, handler: unknown) => {
    if (config.auth !== false) throw new Error('Catalogue must be public');
    return handler;
  },
}));

import { GET } from '@/app/api/subscriptions/plans/route';

const read = () =>
  GET(new NextRequest('http://localhost/api/subscriptions/plans'), {
    params: Promise.resolve({}),
  });

beforeEach(() => {
  from.mockReturnValue({ select });
  select.mockReturnValue({ order });
});

it('returns only advertised GBP plans and public feature fields', async () => {
  order.mockResolvedValue({
    data: ['free', 'basic', 'professional', 'enterprise', 'internal'].map(
      (plan_type) => ({
        plan_type,
        max_jobs: plan_type === 'basic' ? 10 : null,
        max_active_jobs: plan_type === 'basic' ? 3 : null,
        additional_features: { internal: true },
        id: 'private-id',
      })
    ),
    error: null,
  });

  const response = await read();
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toContain('public');
  expect(from).toHaveBeenCalledWith('subscription_features');
  expect(select).toHaveBeenCalledWith(
    'plan_type, max_jobs, max_active_jobs, priority_support, advanced_analytics, custom_branding, api_access'
  );
  const { plans } = await response.json();
  expect(plans).toEqual(
    [
      { planType: 'basic', name: 'Basic', price: 0 },
      { planType: 'professional', name: 'Professional', price: 29 },
      { planType: 'enterprise', name: 'Business', price: 99 },
    ].map((plan) => ({
      ...plan,
      currency: 'gbp',
      features: {
        maxJobs: plan.planType === 'basic' ? 10 : null,
        maxActiveJobs: plan.planType === 'basic' ? 3 : null,
        prioritySupport: false,
        advancedAnalytics: false,
        customBranding: false,
        apiAccess: false,
        additionalFeatures: {},
      },
    }))
  );
});

it.each([
  { data: [], error: null },
  { data: null, error: { message: 'database error' } },
])('does not cache unavailable plans', async (result) => {
  order.mockResolvedValue(result);
  const response = await read();
  expect(response.status).toBe(503);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(await response.text()).not.toContain('database error');
});
