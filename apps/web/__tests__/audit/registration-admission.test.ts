import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  policy: undefined as unknown,
  rpc: vi.fn(),
  audit: vi.fn(),
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (policy: unknown, handler: unknown) => {
    m.policy = policy;
    return handler;
  },
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { rpc: m.rpc },
}));
vi.mock('@/lib/services/admin/AdminActivityLogger', () => ({
  AdminActivityLogger: { logFromRequest: m.audit },
}));

import { POST } from '@/app/api/admin/users/beta-invitations/route';
const email = 'synthetic@example.test';
const id = '23152a57-b909-4259-aecc-dd8b9beb7c54';
const run = (body: object) =>
  (POST as unknown as (req: NextRequest, ctx: unknown) => Promise<Response>)(
    new NextRequest(
      'https://example.invalid/api/admin/users/beta-invitations',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    ),
    { user: { id: 'reviewer' } }
  );

describe('beta admission', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.rpc.mockResolvedValue({ data: id, error: null });
  });
  it('requires a current database admin, fresh MFA, CSRF and rate limiting', () => {
    expect(m.policy).toMatchObject({
      roles: ['admin'],
      requireDbAdmin: true,
      requireMfaVerifiedWithinMinutes: 15,
      rateLimit: { maxRequests: 10, windowMs: 60_000 },
    });
    expect(m.policy).not.toMatchObject({ csrf: false });
  });
  it.each([
    ['issue', 201],
    ['revoke', 200],
  ] as const)('can %s one reviewed invitation', async (action, expected) => {
    const response = await run({ email: '  Synthetic@EXAMPLE.test ', action });
    expect(response.status).toBe(expected);
    expect(m.rpc).toHaveBeenCalledWith('manage_beta_invitation', {
      p_admin: 'reviewer',
      p_action: action,
      p_email: email,
    });
    expect(m.audit).toHaveBeenCalledWith(
      expect.anything(),
      'reviewer',
      action + '_beta_invitation',
      'user_management',
      expect.any(String),
      'beta_invitation',
      id
    );
    const text = await response.text();
    expect(text).not.toContain(id);
    expect(text).not.toContain(email);
  });
  it.each([
    { action: 'issue', email, p_admin: 'override' },
    { action: 'issue', email, role: 'admin' },
    { action: 'issue', email, purpose: 'fixture' },
    { action: 'staff', email },
    { action: 'issue', email: 'invalid' },
  ])('refuses unexpected or malformed input %#', async (payload) => {
    const response = await run(payload);
    expect(response.status).toBe(400);
    expect(m.rpc).not.toHaveBeenCalled();
  });
  it.each([
    ['42501', 403],
    ['23505', 409],
    ['P0002', 404],
    ['XX000', 500],
  ] as const)('fails safely for %s', async (code, statusCode) => {
    m.rpc.mockResolvedValueOnce({ data: null, error: { code } });
    await expect(run({ action: 'issue', email })).rejects.toMatchObject({
      statusCode,
    });
    expect(m.audit).not.toHaveBeenCalled();
  });
  it('does not claim success without the recorded invitation ID', async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(run({ action: 'issue', email })).rejects.toMatchObject({
      statusCode: 500,
    });
    expect(m.audit).not.toHaveBeenCalled();
  });
});
