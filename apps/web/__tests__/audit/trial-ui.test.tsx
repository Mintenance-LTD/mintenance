import { fireEvent, render, screen, cleanup } from '@testing-library/react';
import { it, expect, vi, afterEach } from 'vitest';
import { startSubscription } from '@/components/checkout/start-subscription';
import { useTrialCheckout } from '@/components/checkout/useTrialCheckout';
import { TrialReturn } from '@/app/subscription/trial-return/TrialReturn';
import { GET as downloadTrialTerms } from '@/app/terms/download-trial/route';
import { TrialOffer, TrialRenewal } from '@/components/checkout/TrialTerms';
import { CurrentPlanCard } from '@/app/homeowner/subscription/current-plan-card';
import { FoundingMemberCard } from '@/app/contractor/(dashboard)/subscription/components/FoundingMemberCard';
import { TrialStatusBanner } from '@/app/contractor/(dashboard)/subscription/components/TrialStatusBanner';
import {
  getHomeownerPlans,
  getContractorPlans,
} from '@/app/pricing/components/pricing-plans';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('provides a copy of the renewal terms that customers can keep', async () => {
  const response = downloadTrialTerms();
  const terms = await response.text();
  expect(response.headers.get('content-disposition')).toContain('attachment');
  expect(terms).toContain('30-day free trial');
  expect(terms).toContain('automatically each month or year');
  expect(terms).toContain('before the trial ends');
  expect(terms).toContain('founding members');
});

it('shows contractor subscription renewal from the live plan instead of asking to subscribe again', () => {
  const data = {
    amount: 29,
    billingCycle: 'monthly' as const,
    trialEnd: null,
    currentPeriodEnd: new Date('2030-07-01T10:00:00Z'),
    cancelAtPeriodEnd: false,
  };
  const { rerender } = render(<TrialStatusBanner subscription={data} />);
  expect(document.body).toHaveTextContent(
    /1 July 2030.*automatically at £29.00 per month/
  );
  expect(document.body).not.toHaveTextContent(/subscribe now/i);
  rerender(
    <TrialStatusBanner subscription={{ ...data, cancelAtPeriodEnd: true }} />
  );
  expect(document.body).toHaveTextContent(
    /renewal cancelled.*without a subscription charge/i
  );
});

const request = {
  method: 'POST',
  body: JSON.stringify({ planType: 'agency', billingCycle: 'yearly' }),
};

it.each([
  ['agency', 'yearly', '£499 per year'],
  ['professional', 'monthly', '£29 per month'],
])(
  'shows £0 today and the selected %s renewal only after eligibility is confirmed',
  async (planType, billingCycle, amount) => {
    function Checkout() {
      const { startSubscription, trialDialog } = useTrialCheckout();
      return (
        <>
          <button
            type='button'
            onClick={() =>
              void startSubscription({
                method: 'POST',
                body: JSON.stringify({ planType, billingCycle }),
              })
            }
          >
            Choose plan
          </button>
          {trialDialog}
        </>
      );
    }
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({
          trialCheckoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_example',
        })
      )
    );
    render(<Checkout />);
    expect(screen.queryByText(/£0 today/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose plan' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(amount);
    expect(dialog).toHaveTextContent(
      /payment method is required.*automatically.*cancel/i
    );
    expect(
      screen.getByRole('button', { name: /Continue to Stripe.*£0 today/ })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  }
);

function checkout(url: unknown) {
  const assign = vi.fn();
  vi.stubGlobal('window', { location: { assign } });
  const send = vi
    .fn()
    .mockResolvedValue(Response.json({ trialCheckoutUrl: url }));
  vi.stubGlobal('fetch', send);
  return { assign, send };
}

it('requests a trial with the selected billing cycle and waits for Stripe', async () => {
  const url = 'https://checkout.stripe.com/c/pay/cs_test_example#return';
  const { assign, send } = checkout(url);
  const review = vi.fn();
  expect(await startSubscription(request, review)).toBeNull();
  expect(assign).not.toHaveBeenCalled();
  expect(review).toHaveBeenCalledOnce();
  review.mock.calls[0][0].proceed();
  expect(assign).toHaveBeenCalledWith(url);
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0][0]).toBe('/api/subscriptions/create');
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual({
    trialCheckout: true,
    reviewChanges: true,
    planType: 'agency',
    billingCycle: 'yearly',
  });
});

it.each([
  'https://checkout.stripe.com.example.invalid/path',
  'http://checkout.stripe.com/',
  'https://checkout.stripe.com:8080/path',
  'https://user@checkout.stripe.com/path',
  '/pricing',
  null,
])('rejects unverifiable checkout URLs (%s)', async (url) => {
  const { assign } = checkout(url);
  await expect(startSubscription(request, vi.fn())).rejects.toThrow('verify');
  expect(assign).not.toHaveBeenCalled();
});

it('keeps existing paid invoice checkout available', async () => {
  const invoice = { requiresPayment: true, subscriptionId: 'ref' };
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(invoice)));
  const review = vi.fn();
  expect(await (await startSubscription(request, review))?.json()).toEqual(
    invoice
  );
  expect(review).not.toHaveBeenCalled();
});

it('only confirms a trial after a verified checkout and can retry a pending one', async () => {
  const call = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ token: 'csrf-token' }))
    .mockResolvedValueOnce(
      Response.json({ active: false, status: 'complete', trialEnd: null })
    )
    .mockResolvedValueOnce(Response.json({ token: 'csrf-token' }))
    .mockResolvedValueOnce(
      Response.json({
        active: true,
        status: 'complete',
        trialEnd: Date.UTC(2030, 5, 30, 23, 30) / 1000,
      })
    );
  vi.stubGlobal('fetch', call);
  render(<TrialReturn role='contractor' sessionId='cs_test_abc' />);
  expect(
    await screen.findByText('Waiting for confirmation')
  ).toBeInTheDocument();
  expect(call.mock.calls[1][0]).toBe('/api/subscriptions/trial/status');
  const options = call.mock.calls[1][1];
  expect(options).toMatchObject({
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  expect(options.headers.get('x-csrf-token')).toBe('csrf-token');
  expect(JSON.parse(options.body)).toEqual({ sessionId: 'cs_test_abc' });
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  expect(await screen.findByText('Your trial is active')).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('1 July 2030');
  expect(
    screen.getByRole('link', { name: 'Manage subscription' })
  ).toHaveAttribute('href', '/contractor/subscription');
  expect(call).toHaveBeenCalledTimes(4);
});

it.each(['open', 'expired', 'unexpected'])(
  'does not trust an unconfirmed %s return',
  async (status) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ token: 'csrf-token' }))
        .mockResolvedValueOnce(
          Response.json({ active: true, status, trialEnd: 1893456000 })
        )
    );
    render(<TrialReturn role='homeowner' sessionId='cs_test_abc' />);
    expect(
      await screen.findByRole('heading', {
        name: /open|expired|couldn’t verify/i,
      })
    ).toBeInTheDocument();
    expect(screen.queryByText('Your trial is active')).not.toBeInTheDocument();
  }
);

it('does not send an absent checkout reference', () => {
  const send = vi.fn();
  vi.stubGlobal('fetch', send);
  render(<TrialReturn role='homeowner' sessionId={null} />);
  expect(send).not.toHaveBeenCalled();
  expect(
    screen.getByRole('link', { name: 'Manage subscription' })
  ).toHaveAttribute('href', '/homeowner/subscription');
});

it('leaves both free plans free and separates the paid trial and founder grant', () => {
  for (const annual of [false, true]) {
    expect(getContractorPlans(annual)[0]).toMatchObject({
      id: 'basic',
      price: 0,
    });
    expect(getHomeownerPlans(annual)[0]).toMatchObject({
      id: 'free',
      price: 0,
    });
  }
  const { rerender } = render(<TrialOffer />);
  expect(document.body).toHaveTextContent(
    /30-day free trial.*payment method is required.*cancel.*automatically/i
  );
  rerender(<FoundingMemberCard />);
  expect(document.body).toHaveTextContent(/no monthly subscription/i);
  expect(document.body).not.toHaveTextContent(/payment method is required/i);
});

it('offers scheduled cancellation before the first payment and confirms it stops renewal', () => {
  const onCancel = vi.fn();
  const plan = {
    id: 'ref',
    status: 'trial',
    amount: 499,
    planName: 'Agency',
    planType: 'agency',
    currency: 'GBP',
    currentPeriodEnd: '2030-07-01T10:00:00Z',
    cancelAtPeriodEnd: false,
  };
  const { rerender } = render(
    <CurrentPlanCard
      subscription={plan}
      earlyAccessEligible={false}
      billingCycle='year'
      saving={false}
      onCancel={onCancel}
      formatAmount={(amount) => '£' + amount}
    />
  );
  expect(document.body).toHaveTextContent(
    /1 July 2030.*automatically at £499 per year/
  );
  fireEvent.click(screen.getByRole('button', { name: 'Cancel trial renewal' }));
  expect(onCancel).toHaveBeenCalledWith(true);
  rerender(
    <TrialRenewal
      end={plan.currentPeriodEnd}
      cancelled
      price='£499'
      interval='year'
    />
  );
  expect(document.body).toHaveTextContent(
    /renewal cancelled.*without a subscription charge/i
  );
  expect(document.body).not.toHaveTextContent(/renews automatically/i);
});
