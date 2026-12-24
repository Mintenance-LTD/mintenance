import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import JobPaymentPage from '@/app/jobs/[id]/payment/page';

// Exercise Next's named-export loading, which the default React.lazy stub omits.
vi.unmock('next/dynamic');
const { router, readUser } = vi.hoisted(() => ({
  router: { push: vi.fn(), back: vi.fn() },
  readUser: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useParams: () => ({ id: 'job' }),
}));
vi.mock('@/lib/auth-client', () => ({ fetchCurrentUser: readUser }));
vi.mock('@/lib/services/JobService', () => ({
  JobService: {
    getJobById: async () => ({
      id: 'job',
      title: 'Fixture',
      homeowner_id: 'owner',
      contractor_id: 'trade',
    }),
  },
}));
vi.mock('@/app/dashboard/components/HomeownerPageWrapper', () => ({
  HomeownerPageWrapper: ({ children }: React.PropsWithChildren) => children,
}));
vi.mock('@/components/payments/PaymentForm', () => ({
  PaymentForm: ({ defaultAmount }: { defaultAmount: number }) => (
    <div>Pay {defaultAmount} through Stripe</div>
  ),
}));

function prepare(totalAmount = 60, contractId = 'signed', cancelled = false) {
  const agreement = {
    schemaVersion: 1,
    contractId,
    contractVersion: 1,
    bidId: 'bid',
    grossMinor: 6000,
    currency: 'gbp',
  };
  const fees = {
    totalAmount,
    contractorPayout: 55,
    platformFee: 5,
    stripeFee: 1,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith('/api/contracts')
        ? Response.json({
            contracts: [
              { job_id: 'job', id: 'draft', status: 'draft' },
              {
                job_id: 'job',
                id: 'signed',
                status: 'accepted',
                cancellation_requested_at: cancelled ? '2026-12-23' : null,
              },
            ],
          })
        : Response.json({ job: { id: 'job' }, fees, agreement })
    )
  );
}
beforeEach(() => {
  readUser.mockResolvedValue({ id: 'owner', role: 'homeowner' });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each([
  [61, 'signed'],
  [60, 'different'],
] as const)(
  'does not render checkout for a conflicting amount or contract %s %s',
  async (total, id) => {
    prepare(total, id);
    render(<JobPaymentPage />);
    expect(
      await screen.findByText(/signed payment amount is unavailable/i)
    ).toBeVisible();
    expect(screen.queryByText(/through Stripe/i)).toBeNull();
  }
);
it('honours a pending cancellation even when the agreement is still accepted', async () => {
  prepare(60, 'signed', true);
  render(<JobPaymentPage />);
  expect(await screen.findByText(/payment paused/i)).toBeVisible();
  expect(screen.queryByText(/through Stripe/i)).toBeNull();
});
it('recovers a failed session read and uses the accepted contract despite a newer draft', async () => {
  prepare();
  readUser.mockRejectedValueOnce(new Error('offline'));
  render(<JobPaymentPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Try Again' }));
  expect(await screen.findByText('Pay 60 through Stripe')).toBeVisible();
  expect(screen.queryByText('Automatic transfer')).toBeNull();
});
