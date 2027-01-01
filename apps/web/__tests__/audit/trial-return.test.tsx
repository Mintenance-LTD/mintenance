import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { redirect } from 'next/navigation';
import TrialReturnPage from '@/app/subscription/trial-return/page';

afterEach(() => {
  cleanup();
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

it('sends an anonymous native browser to the app without the Checkout reference', async () => {
  const calls = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }));
  vi.stubGlobal('fetch', calls);
  await land();
  await waitFor(() =>
    expect(redirect).toHaveBeenCalledWith('/pricing/return-to-app')
  );
  expect(calls).toHaveBeenCalledTimes(1);
  expect(document.body).not.toHaveTextContent('cs_test_fromStripe');
});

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
