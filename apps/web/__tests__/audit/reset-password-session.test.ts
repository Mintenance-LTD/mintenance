import { beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
const m = vi.hoisted(() => ({
  session: vi.fn(),
  profile: vi.fn(),
  filter: vi.fn(),
  rpc: vi.fn(),
  update: vi.fn(),
  signOut: vi.fn(),
  breach: vi.fn(),
}));
vi.mock('bcryptjs', () => ({ default: { hash: async () => 'verifier' } }));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    rpc: (name: string, args: unknown) =>
      name === 'password_write_mode'
        ? Promise.resolve({ data: 'strict', error: null })
        : m.rpc(name, args),
    from: () => ({ select: () => ({ eq: m.filter }) }),
  },
  createAnonClient: () => ({
    auth: { setSession: m.session, updateUser: m.update, signOut: m.signOut },
  }),
}));
vi.mock('@/lib/supabase', () => ({ isSupabaseConfigured: true }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/rate-limiter', () => ({
  checkPasswordResetRateLimit: async () => ({ allowed: true }),
}));
vi.mock('@mintenance/auth', () => ({
  PasswordValidator: { validate: () => ({ isValid: true }) },
  checkPasswordBreach: m.breach,
}));
import { POST } from '@/app/api/auth/reset-password/route';
const user = {
  id: 'synthetic-user',
  recovery_sent_at: new Date(Date.now() - 60000).toISOString(),
};
function sessionToken(
  method: string,
  timestamp = Math.floor(Date.now() / 1000),
  sub = user.id
) {
  const payload = Buffer.from(
    JSON.stringify({ sub, amr: [{ method, timestamp }] })
  ).toString('base64url');
  return 'syntheticheader.' + payload + '.synthetic-signature';
}
const accessToken = sessionToken('otp');
const request = (body: unknown) =>
  new NextRequest('http://localhost/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(body),
  });
beforeEach(() => {
  m.breach.mockResolvedValue({ checked: true, isBreached: false });
  m.filter.mockReturnValue({ single: m.profile });
  m.profile.mockResolvedValue({ data: { role: 'homeowner' }, error: null });
  m.session.mockResolvedValue({
    data: { user, session: { user, access_token: accessToken } },
    error: null,
  });
  m.rpc.mockResolvedValue({ data: 'Mw1!' + 'a'.repeat(64), error: null });
  m.update.mockResolvedValue({
    data: { user: { id: 'synthetic-user' } },
    error: null,
  });
  m.signOut.mockResolvedValue({ error: null });
});
it('rejects an unavailable security check before changing the recovered account password', async () => {
  m.breach.mockResolvedValue({ checked: false, isBreached: false });
  await expect(
    POST(
      request({
        accessToken,
        refreshToken: 'synthetic-refresh',
        password: 'Fresh-Password!7429',
      }),
      {} as never
    )
  ).rejects.toMatchObject({ statusCode: 503 });
  expect(m.update).not.toHaveBeenCalled();
});
it('restores the complete recovery session before changing the password', async () => {
  const response = await POST(
    request({
      accessToken,
      refreshToken: 'synthetic-refresh',
      password: 'Fresh-Password!7429',
    }),
    {} as never
  );
  expect(response.status).toBe(200);
  expect(m.session).toHaveBeenCalledWith({
    access_token: accessToken,
    refresh_token: 'synthetic-refresh',
  });
  expect(m.rpc).toHaveBeenCalledWith('prepare_checked_password', {
    p_user_id: 'synthetic-user',
    p_email: null,
    p_verifier: 'verifier',
  });
  expect(m.update).toHaveBeenCalledWith({ password: 'Mw1!' + 'a'.repeat(64) });
  expect(m.signOut).toHaveBeenCalled();
});
it('rejects incomplete recovery credentials before updating an account', async () => {
  await expect(
    POST(request({ accessToken, password: 'Fresh-Password!7429' }), {} as never)
  ).rejects.toThrow();
  expect(m.session).not.toHaveBeenCalled();
  expect(m.update).not.toHaveBeenCalled();
});
it('does not change a password when Supabase rejects the recovery session', async () => {
  m.session.mockResolvedValue({ error: { message: 'Session expired' } });
  await expect(
    POST(
      request({
        accessToken,
        refreshToken: 'synthetic-refresh',
        password: 'Fresh-Password!7429',
      }),
      {} as never
    )
  ).rejects.toThrow('Invalid or expired reset link');
  expect(m.update).not.toHaveBeenCalled();
});

it.each([
  sessionToken('password'),
  sessionToken('oauth'),
  sessionToken('otp', Math.floor(Date.now() / 1000) - 1800),
  sessionToken('recovery', Math.floor(Date.now() / 1000) + 120),
  sessionToken('otp', undefined, 'another-user'),
])(
  'rejects unrelated or stale sessions before preparing a write',
  async (token) => {
    m.session.mockResolvedValue({
      data: { user, session: { user, access_token: token } },
      error: null,
    });
    await expect(
      POST(
        request({
          accessToken: token,
          refreshToken: 'synthetic-refresh',
          password: 'Fresh-Password!7429',
        }),
        {} as never
      )
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  }
);
it('requires the recovery dispatch for implicit OTP links', async () => {
  m.session.mockResolvedValue({
    data: {
      user: { id: user.id },
      session: { user, access_token: accessToken },
    },
    error: null,
  });
  await expect(
    POST(
      request({
        accessToken,
        refreshToken: 'synthetic-refresh',
        password: 'Fresh-Password!7429',
      }),
      {} as never
    )
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(m.rpc).not.toHaveBeenCalled();
});

it.each(['admin', 'contractor', 'unavailable'])(
  'selects a fixed login after verified %s recovery',
  async (role) => {
    if (role === 'unavailable')
      m.profile.mockRejectedValueOnce(new Error('network'));
    else m.profile.mockResolvedValueOnce({ data: { role }, error: null });
    const response = await POST(
      request({
        accessToken,
        refreshToken: 'synthetic-refresh',
        password: 'Fresh-Password!7429',
      }),
      {} as never
    );
    expect(m.filter).toHaveBeenCalledWith('id', 'synthetic-user');
    expect(await response.json()).toMatchObject({
      success: true,
      loginPath: role === 'admin' ? '/admin/login' : '/login',
    });
    expect(m.signOut).toHaveBeenCalled();
  }
);
