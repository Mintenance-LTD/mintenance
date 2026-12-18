// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
const { rpc, lookup } = vi.hoisted(() => ({ rpc: vi.fn(), lookup: vi.fn() }));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: { rpc } }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_: unknown, handler: unknown) => handler,
}));
vi.mock('@mintenance/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mintenance/auth')>()),
  checkPasswordBreach: lookup,
}));
import { POST } from '@/app/api/auth/check-password-breach/route';
import { preparePasswordWrite } from '@/lib/checked-password';
const password = 'Example-Only-9834!';
const signupEmail = 'test@example.invalid';
const ticket = 'Mw1!' + 'b'.repeat(64);
const authUrl = 'https://staging.example.invalid';
const signup = (body: object = { password, signupEmail }) =>
  POST(
    new NextRequest('https://example.invalid/api/auth/check-password-breach', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    {} as never
  );
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', authUrl);
  lookup.mockReset().mockResolvedValue({ checked: true, isBreached: false });
  rpc
    .mockReset()
    .mockResolvedValueOnce({ data: 'strict', error: null })
    .mockResolvedValue({ data: ticket, error: null });
});
afterEach(() => vi.unstubAllEnvs());
it('binds a fresh bcrypt verifier to the checked signup, without exposing it to mobile', async () => {
  const response = await signup();
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(await response.json()).toEqual({
    checked: true,
    isBreached: false,
    ticket,
    authUrl,
  });
  expect(lookup).toHaveBeenCalledWith(password);
  expect(rpc.mock.calls[0]).toEqual(['password_write_mode']);
  const [name, body] = rpc.mock.calls[1];
  expect(name).toBe('prepare_checked_password');
  expect(body).toEqual({
    p_user_id: null,
    p_email: signupEmail,
    p_verifier: expect.stringMatching(/^\$2a\$12\$/),
  });
  expect(await bcrypt.compare(password, body.p_verifier)).toBe(true);
  expect(await bcrypt.compare(ticket, body.p_verifier)).toBe(false);
});
it.each([
  { checked: true, isBreached: true },
  { checked: false, isBreached: false },
  { checked: true },
  null,
])('never authorises a breached or incomplete check', async (result) => {
  lookup.mockResolvedValue(result);
  await expect(signup()).rejects.toMatchObject({
    statusCode: result?.isBreached ? 400 : 503,
  });
  expect(rpc).not.toHaveBeenCalled();
});
it.each([
  'A1a!' + 'x'.repeat(69),
  'A1a!' + 'ü'.repeat(35),
  'Test\u0000Aa!12',
  'Test\ud800Aa!12',
  'NoDigitsHere!',
])('blocks invalid or truncated inputs before lookup', async (value) => {
  await expect(
    preparePasswordWrite(value, { userId: 'synthetic' })
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(lookup).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});
it('refuses client-supplied user IDs and verifiers', async () => {
  await expect(
    signup({ signupEmail, password, userId: 'other', verifier: 'fake' })
  ).rejects.toMatchObject({ statusCode: 400 });
  expect(rpc).not.toHaveBeenCalled();
});
it.each([
  { data: null, error: {} },
  { data: 'invalid', error: null },
])('never falls back to an unchecked native write', async (result) => {
  rpc.mockResolvedValue(result);
  await expect(
    preparePasswordWrite(password, { userId: 'synthetic' })
  ).rejects.toMatchObject({ statusCode: 503 });
});

it('never returns the checked password or a ticket in compatibility mode', async () => {
  rpc.mockReset().mockResolvedValue({ data: 'compatibility', error: null });
  const response = await signup();
  expect(await response.json()).toEqual({
    checked: true,
    isBreached: false,
    authUrl,
    mode: 'compatibility',
  });
  expect(await preparePasswordWrite(password, { userId: 'synthetic' })).toBe(
    password
  );
  expect(lookup).toHaveBeenCalledTimes(2);
  expect(rpc.mock.calls).toEqual([
    ['password_write_mode'],
    ['password_write_mode'],
  ]);
});
it.each([null, false, 'unavailable', '', {}, 'compat'])(
  'rejects unknown policy %j',
  async (data) => {
    rpc.mockReset().mockResolvedValue({ data, error: null });
    await expect(signup()).rejects.toMatchObject({ statusCode: 503 });
    expect(rpc).toHaveBeenCalledTimes(1);
  }
);
it('does not trust compatibility if the policy RPC reports an error', async () => {
  rpc.mockReset().mockResolvedValue({ data: 'compatibility', error: {} });
  await expect(signup()).rejects.toMatchObject({ statusCode: 503 });
});
