'use client';

import Link from 'next/link';
import { redirect } from 'next/navigation';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { fetchWithCSRF } from '@/lib/hooks/useCSRF';
import { formatTrialDate } from '@/components/checkout/TrialTerms';

const checkoutStatus = z.object({
  active: z.boolean(),
  status: z.enum(['open', 'expired', 'complete']),
  trialEnd: z.number().int().positive().max(253402300799).nullable(),
});

// Stripe's cross-site navigation omits SameSite=Strict login cookies. Wait
// for a same-origin session read before mounting the protected status check.
export function TrialReturnGate({ sessionId }: { sessionId: string | null }) {
  const { user, loading, error, refresh } = useCurrentUser();
  if (loading || error)
    return (
      <main className='mx-auto max-w-xl px-6 py-20 text-slate-900'>
        <h1 role='status' className='mb-4 text-2xl font-semibold'>
          {loading
            ? 'Checking your account…'
            : 'We couldn’t check your account'}
        </h1>
        {!loading && (
          <button
            type='button'
            className='rounded-lg bg-teal-800 px-5 py-3 font-semibold text-white'
            onClick={refresh}
          >
            Check again
          </button>
        )}
      </main>
    );
  // Native Checkout can open in a separate browser with no web session.
  // Never send the Checkout reference through a login or app redirect.
  if (!user) return redirect('/pricing/return-to-app');
  if (user.role !== 'homeowner' && user.role !== 'contractor')
    return redirect('/pricing');
  return <TrialReturn role={user.role} sessionId={sessionId} />;
}

export function TrialReturn({
  sessionId,
  role,
}: {
  sessionId: string | null;
  role: 'homeowner' | 'contractor';
}) {
  const [result, setResult] = useState<
    z.infer<typeof checkoutStatus> | 'error' | null
  >(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!sessionId) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function check() {
      try {
        const response = await fetchWithCSRF(
          '/api/subscriptions/trial/status',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionId }),
            cache: 'no-store',
            signal,
          }
        );
        if (!response.ok) throw new Error();
        const status = checkoutStatus.parse(await response.json());
        // A past trial end can accompany a subscription that has since renewed.
        if (status.trialEnd && status.trialEnd * 1000 <= Date.now())
          status.trialEnd = null;
        if (!signal.aborted) setResult(status);
      } catch {
        if (!signal.aborted) setResult('error');
      }
    }
    void check();
    return () => controller.abort();
  }, [sessionId, attempt]);

  const contractor = role === 'contractor';
  const plans = contractor ? '/pricing?audience=contractor' : '/pricing';
  const dashboard = contractor
    ? '/contractor/dashboard-enhanced'
    : '/dashboard';
  const status = result && result !== 'error' ? result : null;
  const active = status?.status === 'complete' && status.active;
  const end = status?.trialEnd
    ? formatTrialDate(new Date(status.trialEnd * 1000))
    : null;
  const retry = sessionId && result && !active && status?.status !== 'expired';
  let title = 'Checking your subscription…';
  let detail = 'Please wait while we confirm your checkout with Stripe.';
  if (!sessionId || result === 'error') {
    title = 'We couldn’t verify your checkout';
    detail =
      'Check your subscription settings before starting another checkout. Contact support if you still need help.';
  } else if (active) {
    title = end ? 'Your trial is active' : 'Your subscription is active';
    detail = end
      ? 'Your trial ends on ' +
        end +
        '. Your plan renews automatically unless you cancel before the trial ends. Check your subscription settings for the price and billing period.'
      : 'Review your billing details in subscription settings.';
  } else if (status?.status === 'expired') {
    title = 'Checkout expired';
    detail = 'Review your current subscription before selecting a plan again.';
  } else if (status?.status === 'open') {
    title = 'Checkout is still open';
    detail =
      'We haven’t confirmed a trial. If you have just finished checkout, check again in a moment.';
  } else if (status) {
    title = 'Waiting for confirmation';
    detail =
      'Stripe checkout is complete. Check again in a moment to confirm your plan before starting another checkout.';
  }
  return (
    <main className='mx-auto max-w-xl px-6 py-20 text-slate-900'>
      <p className='mb-4 text-sm font-semibold text-teal-800'>Mintenance</p>
      <div role='status' aria-live='polite'>
        <h1 className='mb-4 text-3xl font-semibold'>{title}</h1>
        <p className='mb-6 leading-relaxed'>{detail}</p>
      </div>
      {retry && (
        <button
          type='button'
          className='mb-6 rounded-lg bg-teal-800 px-5 py-3 font-semibold text-white'
          onClick={() => {
            setResult(null);
            setAttempt((n) => n + 1);
          }}
        >
          Check again
        </button>
      )}
      <nav
        aria-label='Subscription links'
        className='flex flex-wrap gap-5 text-teal-800 underline'
      >
        <Link href={'/' + role + '/subscription'}>Manage subscription</Link>
        <Link href={plans}>View plans</Link>
        <Link href={dashboard}>Dashboard</Link>
        <Link href='/support'>Support</Link>
      </nav>
    </main>
  );
}
