import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/auth/post-signup-reconciliation/route';

const initializeTrial = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/services/subscription/TrialService', () => ({
  TrialService: { initializeTrial },
}));

const handler = POST as unknown as (
  request: NextRequest,
  context: { user: { id: string; role: string } }
) => Promise<Response>;

function reconcile(role: string, hint?: string) {
  return handler(
    new NextRequest('http://localhost/api/auth/post-signup-reconciliation', {
      method: 'POST',
      body: JSON.stringify({ role: hint }),
    }),
    { user: { id: 'authenticated-user', role } }
  );
}

beforeEach(() => initializeTrial.mockReset());

it('rejects a stale role without creating a trial', async () => {
  const response = await reconcile('homeowner', 'contractor');
  expect(response.status).toBe(409);
  expect(initializeTrial).not.toHaveBeenCalled();
});

it('keeps homeowner reconciliation free of trial side effects', async () => {
  const response = await reconcile('homeowner');
  expect(await response.json()).toMatchObject({ role: 'homeowner', actions: [] });
  expect(initializeTrial).not.toHaveBeenCalled();
});

it.each(['contractor', undefined])('uses the authenticated contractor with hint %s', async hint => {
  initializeTrial.mockResolvedValueOnce(true);
  const response = await reconcile('contractor', hint);
  expect(initializeTrial).toHaveBeenCalledExactlyOnceWith('authenticated-user');
  expect(await response.json()).toMatchObject({ actions: ['trial_initialized'] });
});
