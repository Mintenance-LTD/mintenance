import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { PasswordValidator } from '@mintenance/auth';
const m = vi.hoisted(() => ({
  policy: undefined as unknown,
  prepare: vi.fn(),
  rpc: vi.fn(),
  create: vi.fn(),
  remove: vi.fn(),
  profile: vi.fn(),
  existing: vi.fn(),
  send: vi.fn(),
  audit: vi.fn(),
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (options: unknown, fn: unknown) => {
    m.policy = options;
    return fn;
  },
}));
vi.mock('@/lib/checked-password', () => ({ preparePasswordWrite: m.prepare }));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    rpc: m.rpc,
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: m.existing }) }),
      update: () => ({
        eq: () => ({ eq: () => ({ select: () => ({ single: m.profile }) }) }),
      }),
    }),
    auth: {
      admin: { createUser: m.create, deleteUser: m.remove },
      resetPasswordForEmail: m.send,
    },
  },
}));
vi.mock('@/lib/services/admin/AdminActivityLogger', () => ({
  AdminActivityLogger: { logFromRequest: m.audit },
}));
import { POST } from '@/app/api/admin/users/create-admin/route';
const email = 'setup@mintenance.co.uk';
const createdId = '08cdbacf-142f-4733-91b9-4e151c70195c';
const run = (address = email) =>
  (POST as unknown as (req: NextRequest, ctx: unknown) => Promise<Response>)(
    new NextRequest('https://example.invalid/api/admin/users/create-admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: address,
        firstName: 'QA',
        lastName: 'Fixture',
      }),
    }),
    { user: { id: 'actor' } }
  );
beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://example.invalid');
  m.existing.mockResolvedValue({ data: null, error: null });
  m.prepare.mockResolvedValue('checked-ticket');
  m.rpc.mockResolvedValue({ data: createdId, error: null });
  m.create.mockResolvedValue({
    data: { user: { id: createdId, email } },
    error: null,
  });
  m.profile.mockResolvedValue({
    data: { id: createdId, role: 'admin' },
    error: null,
  });
  m.send.mockResolvedValue({ error: null });
  m.remove.mockResolvedValue({ error: null });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
it('requires recent staff verification, checks a disposable password and sends only a recovery link', async () => {
  expect(m.policy).toEqual(
    expect.objectContaining({
      roles: ['admin'],
      requireMfaVerifiedWithinMinutes: 15,
    })
  );
  const response = await run();
  expect(response.status).toBe(201);
  const [value, target] = m.prepare.mock.calls[0];
  expect(PasswordValidator.validate(value).isValid).toBe(true);
  expect(Buffer.byteLength(value)).toBeLessThanOrEqual(72);
  expect(target).toEqual({ email });
  expect(m.rpc).toHaveBeenCalledWith('issue_registration_admission', {
    p_email: email,
    p_purpose: 'staff',
    p_admin: 'actor',
  });
  expect(m.create).toHaveBeenCalledWith(
    expect.objectContaining({
      id: createdId,
      email,
      email_confirm: false,
      password: 'checked-ticket',
    })
  );
  expect(m.send).toHaveBeenCalledWith(email, {
    redirectTo: 'https://example.invalid/reset-password',
  });
  expect(m.audit).toHaveBeenCalledOnce();
  expect(m.remove).not.toHaveBeenCalled();
  const output = await response.text();
  expect(output).not.toContain(value);
  expect(output).not.toContain('checked-ticket');
});
it('refuses external addresses before requesting an approval', async () => {
  await expect(run('staff@example.invalid')).rejects.toMatchObject({
    statusCode: 400,
  });
  expect(m.prepare).not.toHaveBeenCalled();
});
it('leaves existing users untouched', async () => {
  m.existing.mockResolvedValueOnce({ data: { id: 'existing' } });
  await expect(run()).rejects.toMatchObject({ statusCode: 409 });
  expect(m.prepare).not.toHaveBeenCalled();
  expect(m.remove).not.toHaveBeenCalled();
});
it('fails closed when checks are unavailable', async () => {
  m.prepare.mockRejectedValueOnce(new Error('unavailable'));
  await expect(run()).rejects.toThrow('unavailable');
  expect(m.create).not.toHaveBeenCalled();
  expect(m.send).not.toHaveBeenCalled();
});
it('never creates a user when the admission is unavailable', async () => {
  m.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } });
  await expect(run()).rejects.toMatchObject({ statusCode: 500 });
  expect(m.create).not.toHaveBeenCalled();
});
it('does not elevate or delete an unexpected account', async () => {
  m.create.mockResolvedValueOnce({
    data: { user: { id: 'unexpected', email } },
    error: null,
  });
  await expect(run()).rejects.toMatchObject({ statusCode: 500 });
  expect(m.profile).not.toHaveBeenCalled();
  expect(m.send).not.toHaveBeenCalled();
  expect(m.remove).not.toHaveBeenCalled();
});
it('cleans up if the role update returns no profile', async () => {
  m.profile.mockResolvedValueOnce({ data: null, error: null });
  await expect(run()).rejects.toMatchObject({ statusCode: 500 });
  expect(m.remove).toHaveBeenCalledWith(createdId);
  expect(m.send).not.toHaveBeenCalled();
});
it('cleans up if the setup email cannot be requested', async () => {
  m.send.mockResolvedValueOnce({ error: { code: 'unavailable' } });
  await expect(run()).rejects.toMatchObject({ statusCode: 500 });
  expect(m.remove).toHaveBeenCalledWith(createdId);
  expect(m.audit).not.toHaveBeenCalled();
});
