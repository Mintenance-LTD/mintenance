import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { redirect } from 'next/navigation';
import { renderToStaticMarkup } from 'react-dom/server';
import TrialReturnPage from '@/app/subscription/trial-return/page';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

async function land(session_id: string | string[] = 'cs_test_fromStripe') {
  render(
    await TrialReturnPage({
      searchParams: Promise.resolve({ session_id }),
    })
  );
}

it.each(['homeowner', 'contractor'])(
  'recovers the %s session with a same-origin request before checking the trial',
  async (role) => {
    const calls = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ user: { role } }))
      .mockResolvedValueOnce(Response.json({ token: 'csrf-token' }))
      .mockResolvedValueOnce(
        Response.json({
          active: true,
          status: 'complete',
          trialEnd: Math.floor(Date.now() / 1000) + 3600,
        })
      );
    vi.stubGlobal('fetch', calls);
    await land();
    expect(await screen.findByText('Your trial is active')).toBeInTheDocument();
    expect(calls).toHaveBeenNthCalledWith(
      1,
      '/api/auth/session',
      expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' })
    );
    expect(calls).toHaveBeenNthCalledWith(
      3,
      '/api/subscriptions/trial/status',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        body: JSON.stringify({ sessionId: 'cs_test_fromStripe' }),
      })
    );
    expect(calls.mock.calls[2][1].headers.get('x-csrf-token')).toBe(
      'csrf-token'
    );
    expect(
      screen.getByRole('link', { name: 'Manage subscription' })
    ).toHaveAttribute('href', '/' + role + '/subscription');
    expect(redirect).not.toHaveBeenCalled();
  }
);

it('renders a safe native return before hydration without claiming a subscription', async () => {
  const markup = renderToStaticMarkup(
    await TrialReturnPage({
      searchParams: Promise.resolve({ session_id: 'cs_test_fromStripe' }),
    })
  );
  expect(markup).toContain('Return to Mintenance');
  expect(markup).toContain('close this window');
  expect(markup).not.toContain('cs_test_fromStripe');
  expect(markup).not.toContain('trial is active');
});

it('keeps the anonymous handoff visible and removes the reference without another navigation', async () => {
  window.history.replaceState(
    null,
    '',
    '/subscription/trial-return?session_id=cs_test_fromStripe'
  );
  const calls = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', calls);
  await land();
  await waitFor(() =>
    expect(window.location.pathname).toBe('/pricing/return-to-app')
  );
  expect(window.location.search).toBe('');
  expect(
    screen.getByRole('heading', { name: 'Return to Mintenance' })
  ).toBeInTheDocument();
  expect(redirect).not.toHaveBeenCalled();
  expect(calls).toHaveBeenCalledTimes(1);
  expect(document.body).not.toHaveTextContent('cs_test_fromStripe');
});

it.each(['account', 'csrf', 'status'])(
  'bounds a stalled %s request and ignores late responses',
  async (stage) => {
    vi.useFakeTimers();
    let resolve!: (result: Response) => void;
    const pending = new Promise<Response>((done) => {
      resolve = done;
    });
    const calls = vi.fn();
    if (stage !== 'account')
      calls.mockResolvedValueOnce(
        Response.json({ user: { role: 'homeowner' } })
      );
    if (stage === 'status')
      calls.mockResolvedValueOnce(Response.json({ token: 'csrf-token' }));
    calls.mockReturnValueOnce(pending);
    vi.stubGlobal('fetch', calls);
    await act(async () => {
      await land();
    });
    const signal = calls.mock.calls.at(-1)?.[1]?.signal;
    expect(signal.aborted).toBe(false);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_001);
    });
    expect(signal.aborted).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Check again' })
    ).toBeInTheDocument();
    await act(async () => {
      resolve(
        Response.json({ active: true, status: 'complete', trialEnd: null })
      );
    });
    expect(
      screen.getByRole('button', { name: 'Check again' })
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('is active');
    expect(
      calls.mock.calls.some(([url]) => url === '/api/subscriptions/create')
    ).toBe(false);
  }
);

it('allows a retry after a transient session failure without trusting duplicate references', async () => {
  const calls = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ user: { role: 'homeowner' } }));
  vi.stubGlobal('fetch', calls);
  await land(['cs_test_first', 'cs_test_second']);
  fireEvent.click(await screen.findByRole('button', { name: 'Check again' }));
  expect(
    await screen.findByText('We couldn’t verify your checkout')
  ).toBeInTheDocument();
  expect(calls).toHaveBeenCalledTimes(2);
  expect(redirect).not.toHaveBeenCalled();
});
