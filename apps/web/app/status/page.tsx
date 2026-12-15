'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Activity, RefreshCw } from 'lucide-react';
import Link from 'next/link';

const states = {
  healthy: ['Checks passed', 'bg-emerald-50 text-emerald-900'],
  degraded: ['Some checks returned a warning', 'bg-amber-50 text-amber-900'],
  unhealthy: ['At least one check failed', 'bg-red-50 text-red-900'],
  unknown: [
    'Could not retrieve the current status',
    'bg-slate-100 text-slate-800',
  ],
} as const;

type Status = keyof typeof states;

export default function StatusPage() {
  const [status, setStatus] = useState<Status>('unknown');
  const [isolatedPayments, setIsolatedPayments] = useState(false);
  const [checked, setChecked] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const request = useRef<AbortController | null>(null);

  const check = useCallback(async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    const timeout = setTimeout(() => controller.abort(), 15000);
    let next: Status = 'unknown';
    let isolated = false;
    try {
      const response = await fetch('/api/health', {
        cache: 'no-store',
        signal: controller.signal,
      });
      const { status, paymentTesting } = await response.json();
      isolated = paymentTesting === 'isolated-qa';
      // A failed service check has a valid result even though it returns 503.
      if (response.ok && (status === 'healthy' || status === 'degraded')) {
        next = status;
      } else if (response.status === 503 && status === 'unhealthy') {
        next = status;
      }
    } catch {
      // A lost connection or an invalid response gives no evidence of an outage.
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setStatus(next);
        setIsolatedPayments(isolated);
        setChecked(new Date());
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void check();
    const interval = setInterval(check, 60000);
    return () => {
      clearInterval(interval);
      request.current?.abort();
      request.current = null;
    };
  }, [check]);

  const [label, colour] = states[status];
  return (
    <main className='mx-auto max-w-2xl px-5 py-12 text-slate-900'>
      <Link
        href='/'
        className='text-sm font-semibold text-teal-800 hover:underline'
      >
        Back to Mintenance
      </Link>
      <h1 className='mt-6 mb-3 text-3xl font-bold'>System status</h1>
      <p className='text-slate-600'>
        This check covers the database, cache and payment service. It reports
        one result for all three and refreshes every minute.
      </p>
      <section className='my-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm'>
        <div
          role='status'
          className={'flex items-center gap-3 p-5 font-semibold ' + colour}
        >
          <Activity aria-hidden='true' className='shrink-0' />
          {checked ? label : 'Checking services…'}
        </div>
        {isolatedPayments && (
          <div className='mx-5 mt-5 rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-800'>
            <h2 className='font-semibold'>Payment testing</h2>
            <p>
              This preview does not receive payment confirmations. Use the
              isolated QA environment for Stripe tests. Other checks can still
              raise warnings here.
            </p>
            <a
              className='mt-2 inline-flex min-h-11 items-center font-semibold text-teal-800 underline'
              href='https://mintenance-native-qa-mintenance.vercel.app/api/health'
              rel='noreferrer'
              target='_blank'
            >
              Check QA service status (new tab)
            </a>
          </div>
        )}
        <div className='flex flex-wrap items-center justify-between gap-3 p-5'>
          <span className='text-sm text-slate-600'>
            {checked && 'Last check at ' + checked.toLocaleTimeString('en-GB')}
          </span>
          <button
            type='button'
            onClick={check}
            disabled={loading}
            className='inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-4 font-semibold hover:bg-slate-50 disabled:opacity-60'
          >
            <RefreshCw size={16} aria-hidden='true' />
            {loading ? 'Checking…' : 'Refresh'}
          </button>
        </div>
      </section>
      <p className='text-sm text-slate-600'>
        Having trouble?{' '}
        <Link
          className='font-semibold text-teal-800 underline'
          href='/account/help'
        >
          Contact support
        </Link>
      </p>
    </main>
  );
}
