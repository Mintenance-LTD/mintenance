import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HomeownerSubscriptionClient } from '@/app/homeowner/subscription/subscription-client';
import { getHomeownerPlans } from '@/app/pricing/components/pricing-plans';
import { getFeatureLimit } from '@/lib/feature-access-config';
import { HOMEOWNER_FEATURES } from '@/lib/feature-access-homeowner';

vi.mock('next/navigation', () => ({
  useRouter: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/lib/hooks/useCSRF', () => ({ useCSRF: () => ({}) }));
vi.mock('@/app/dashboard/components/HomeownerPageWrapper', () => ({
  HomeownerPageWrapper: ({ children }: { children: ReactNode }) => children,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const unsupported =
  /bulk job|bulk compliance|activity audit|complete audit|dedicated support/i;
const benefits = [
  'Unlimited properties',
  'Up to 10 team members per property, including pending invites',
  'Admin, manager or viewer access per property',
  'Portfolio compliance summary (PDF)',
];

it.each([false, true])(
  'describes the Agency limits for annual billing %s',
  (annual) => {
    const agency = getHomeownerPlans(annual).find(
      (plan) => plan.id === 'agency'
    );
    expect(
      getFeatureLimit('HOMEOWNER_PROPERTY_LIMIT', 'homeowner', 'agency')
    ).toBe('unlimited');
    expect(agency?.features).toEqual(expect.arrayContaining(benefits));
    expect(agency?.features.join(' ')).not.toMatch(unsupported);
  }
);

it('shows the same claims when upgrading and on the current Agency plan', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ role: 'homeowner', subscription: null })
      )
      .mockResolvedValueOnce(
        Response.json({
          role: 'homeowner',
          subscription: {
            planType: 'agency',
            planName: 'Agency',
            status: 'active',
            amount: 49.99,
            currency: 'GBP',
          },
        })
      )
  );
  const user = { id: 'test', name: 'Owner', email: 'owner@example.test' };
  for (const upgrading of [true, false]) {
    const view = render(<HomeownerSubscriptionClient user={user} />);
    await screen.findByText('Your Plan Includes');
    for (const label of benefits) {
      expect(screen.getAllByText(label)).toHaveLength(upgrading ? 2 : 1);
    }
    expect(view.container).not.toHaveTextContent(unsupported);
    view.unmount();
  }
});

it('limits the paywall to accurate feature descriptions', () => {
  const {
    HOMEOWNER_TEAM_ACCESS: team,
    HOMEOWNER_BULK_OPERATIONS: portfolio,
    HOMEOWNER_ACTIVITY_AUDIT_LOG: activity,
    HOMEOWNER_DEDICATED_SUPPORT: support,
  } = HOMEOWNER_FEATURES;
  expect(team.description).toMatch(
    /10 team members per property, including pending invites/i
  );
  expect(team.upgradeMessage).toMatch(
    /admin, manager or viewer access per property/i
  );
  expect(portfolio.description).toMatch(
    /compliance summary \(PDF\) on the web/i
  );
  for (const item of [team, portfolio, activity, support]) {
    expect(
      [item.name, item.description, item.upgradeMessage].join(' ')
    ).not.toMatch(unsupported);
  }
});
