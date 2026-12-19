import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMobileRelay, type RelayDependencies } from './handler.ts';

const id = '11111111-1111-4111-8111-111111111111';
// Model the URL actually received after the hosted gateway strips /functions/v1.
const base = 'https://example.supabase.co/mobile-api-relay';
const request = (path = '/api/users/profile', init: RequestInit = {}) =>
  new Request(base + path, {
    ...init,
    headers: { authorization: 'Bearer user.jwt.token', ...init.headers },
  });
function fixture(overrides: Partial<RelayDependencies> = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  let verifications = 0;
  const handler = createMobileRelay({
    bypassSecret: 'server-only-synthetic-secret',
    allowedUserIds: [id],
    verifyUser: async () => {
      verifications++;
      return { id, confirmed: true };
    },
    fetch: (async (url, init) => {
      calls.push({ url: String(url), init: init! });
      return Response.json({ profile: { id } });
    }) as typeof fetch,
    ...overrides,
  });
  return { handler, calls, verifications: () => verifications };
}

test('MFA and signup reconciliation require the approved user bearer token', async () => {
  for (const [method, path] of [
    ['POST', '/api/auth/post-signup-reconciliation'],
    ['GET', '/api/auth/mfa/status'],
    ['POST', '/api/auth/mfa/enroll/totp'],
    ['POST', '/api/auth/mfa/verify-enrollment'],
    ['POST', '/api/auth/mfa/disable'],
  ]) {
    const f = fixture();
    assert.equal((await f.handler(request(path, { method }))).status, 200);
    assert.equal(f.verifications(), 1);
    assert.equal(
      new Headers(f.calls[0].init.headers).get('authorization'),
      'Bearer user.jwt.token'
    );
    const revoked = fixture({
      verifyUser: async () => ({ id, confirmed: true, betaApproved: false }),
    });
    assert.equal(
      (await revoked.handler(request(path, { method }))).status,
      403
    );
    assert.equal(revoked.calls.length, 0);
  }
});

test('account allowlist does not open other auth routes, methods or nested paths', async () => {
  for (const [method, path] of [
    ['GET', '/api/auth/post-signup-reconciliation'],
    ['POST', '/api/auth/post-signup-reconciliation/extra'],
    ['POST', '/api/auth/mfa/status'],
    ['GET', '/api/auth/mfa/disable'],
    ['DELETE', '/api/auth/mfa/enroll/totp'],
    ['POST', '/api/auth/mfa/enroll/totp/extra'],
    ['POST', '/api/auth/login'],
    ['POST', '/api/auth/mfa/step-up'],
    ['GET', '/api/auth/mfa/status/'],
  ]) {
    const f = fixture();
    assert.equal((await f.handler(request(path, { method }))).status, 403);
    assert.equal(f.calls.length, 0);
  }
});

test('database approval admits a confirmed user outside the original snapshot', async () => {
  const f = fixture({
    verifyUser: async () => ({
      id: '22222222-2222-4222-8222-222222222222',
      confirmed: true,
      betaApproved: true,
    }),
  });
  assert.equal((await f.handler(request('/api/support/tickets'))).status, 200);
});
test('database revocation overrides an originally approved account', async () => {
  const f = fixture({
    verifyUser: async () => ({ id, confirmed: true, betaApproved: false }),
  });
  assert.equal((await f.handler(request())).status, 403);
  assert.equal(f.calls.length, 0);
});
test('beta approval cannot bypass email verification or admin route isolation', async () => {
  const f = fixture({
    verifyUser: async () => ({ id, confirmed: false, betaApproved: true }),
  });
  assert.equal((await f.handler(request())).status, 403);
  const verified = fixture({
    verifyUser: async () => ({ id, confirmed: true, betaApproved: true }),
  });
  assert.equal(
    (await verified.handler(request('/api/admin/support'))).status,
    403
  );
});

test('approved user gets profile using their own bearer token and a fixed upstream', async () => {
  const f = fixture();
  const response = await f.handler(request('/api/users/profile?view=mobile'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { profile: { id } });
  assert.equal(
    f.calls[0].url,
    'https://www.mintenance.co.uk/api/users/profile?view=mobile'
  );
  const headers = new Headers(f.calls[0].init.headers);
  assert.equal(headers.get('authorization'), 'Bearer user.jwt.token');
  assert.equal(
    headers.get('x-vercel-protection-bypass'),
    'server-only-synthetic-secret'
  );
  assert.equal(f.calls[0].init.redirect, 'manual');
});

test('external URL form preserves the same fixed upstream and authentication', async () => {
  const f = fixture();
  const response = await f.handler(
    new Request(
      'https://example.supabase.co/functions/v1/mobile-api-relay/api/users/profile?view=mobile',
      { headers: { authorization: 'Bearer user.jwt.token' } }
    )
  );
  assert.equal(response.status, 200);
  assert.equal(f.verifications(), 1);
  assert.equal(
    f.calls[0].url,
    'https://www.mintenance.co.uk/api/users/profile?view=mobile'
  );
});

test('lookalike function prefixes and bare API paths remain denied', async () => {
  const f = fixture();
  for (const path of [
    '/api/users/profile',
    '/mobile-api-relay-other/api/users/profile',
    '/other/mobile-api-relay/api/users/profile',
    '/functions/v1/mobile-api-relay-other/api/users/profile',
    '/functions/v1/mobile-api-relay/api/admin/users',
    '/mobile-api-relay//api/users/profile',
  ]) {
    const response = await f.handler(
      new Request('https://example.supabase.co' + path, {
        headers: { authorization: 'Bearer user.jwt.token' },
      })
    );
    assert.equal(response.status, 403, path);
  }
  assert.equal(f.verifications(), 0);
  assert.equal(f.calls.length, 0);
});

for (const options of [
  { allowedUserIds: [] },
  { allowedUserIds: ['*'] },
  { bypassSecret: '' },
]) {
  test(`fails closed for configuration ${JSON.stringify(options)}`, async () => {
    const f = fixture(options);
    assert.equal((await f.handler(request())).status, 503);
    assert.equal(f.calls.length, 0);
  });
}
test('missing or invalid auth never reaches Vercel', async () => {
  const f = fixture({ verifyUser: async () => null });
  assert.equal(
    (await f.handler(new Request(base + '/api/users/profile'))).status,
    401
  );
  assert.equal((await f.handler(request())).status, 401);
  assert.equal(f.calls.length, 0);
});
test('valid non-beta and unconfirmed accounts are denied before forwarding', async () => {
  for (const user of [
    { id: '22222222-2222-4222-8222-222222222222', confirmed: true },
    { id, confirmed: false },
  ]) {
    const f = fixture({ verifyUser: async () => user });
    assert.equal((await f.handler(request())).status, 403);
    assert.equal(f.calls.length, 0);
  }
});
test('Auth transport failure is availability failure, not a revoked user session', async () => {
  const f = fixture({
    verifyUser: async () => {
      throw new Error('sensitive transport detail');
    },
  });
  const response = await f.handler(request());
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /sensitive/);
  assert.equal(f.calls.length, 0);
});
test('reserved, encoded and non-API paths cannot become a general hosting bypass', async () => {
  const f = fixture();
  for (const path of [
    '/login',
    '/api/cron/model-retraining',
    '/api/admin/users',
    '/api/building-surveyor/retrain',
    '/api/building-surveyor/corrections/example/approve',
    '/api/auth/login',
    '/api/webhooks/stripe',
    '/api/jobs/%2fadmin',
    '/api/jobs//x',
    '/api/jobs/../../admin',
    '/api/jobs/%252e%252e/admin',
  ]) {
    assert.equal((await f.handler(request(path))).status, 403, path);
  }
  assert.equal(f.verifications(), 0);
  assert.equal(f.calls.length, 0);
});
test('caller cookies, trusted headers and bypass parameters are never forwarded as credentials', async () => {
  const f = fixture();
  await f.handler(
    request('/api/jobs', {
      headers: {
        cookie: 'session=other-user',
        'x-vercel-protection-bypass': 'attacker',
        'x-forwarded-for': '127.0.0.1',
        'x-user-id': 'other-user',
        'x-cron-signature': 'fake',
      },
    })
  );
  const headers = new Headers(f.calls[0].init.headers);
  for (const name of [
    'cookie',
    'x-forwarded-for',
    'x-user-id',
    'x-cron-signature',
  ])
    assert.equal(headers.get(name), null);
  assert.equal(
    headers.get('x-vercel-protection-bypass'),
    'server-only-synthetic-secret'
  );
});
test('mutation body and idempotency key survive without replay', async () => {
  const f = fixture();
  await f.handler(
    request('/api/onboarding/progress', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'synthetic-request',
      },
      body: '{"step":3}',
    })
  );
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].init.method, 'PUT');
  assert.equal(
    new TextDecoder().decode(f.calls[0].init.body as Uint8Array),
    '{"step":3}'
  );
  assert.equal(
    new Headers(f.calls[0].init.headers).get('idempotency-key'),
    'synthetic-request'
  );
});
test('upstream ownership and revoked-session rejections are preserved', async () => {
  for (const status of [401, 403, 404]) {
    const f = fixture({
      fetch: (async () =>
        Response.json({ error: 'Denied' }, { status })) as typeof fetch,
    });
    assert.equal((await f.handler(request())).status, status);
  }
});
test('upstream hosting gate and redirects become availability errors without leaking secrets', async () => {
  for (const upstream of [
    Response.json(
      { message: 'Protected by Vercel Authentication' },
      { status: 401 }
    ),
    new Response('<html>private login</html>', {
      headers: { 'content-type': 'text/html' },
    }),
    new Response(null, {
      status: 302,
      headers: { location: 'https://evil.example/secret' },
    }),
  ]) {
    const f = fixture({ fetch: (async () => upstream) as typeof fetch });
    const response = await f.handler(request());
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('location'), null);
    assert.doesNotMatch(await response.text(), /secret|private login/);
  }
});
test('upstream cookies and diagnostic headers never reach clients', async () => {
  const f = fixture({
    fetch: (async () =>
      Response.json(
        { ok: true },
        {
          headers: {
            'set-cookie': 'secret=value',
            'x-vercel-protection-bypass': 'secret',
          },
        }
      )) as typeof fetch,
  });
  const response = await f.handler(request());
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(response.headers.get('x-vercel-protection-bypass'), null);
  assert.equal(response.headers.get('cache-control'), 'no-store');
});
test('oversized request is refused before forwarding', async () => {
  const f = fixture();
  const response = await f.handler(
    request('/api/jobs', {
      method: 'POST',
      body: 'x'.repeat(8 * 1024 * 1024 + 1),
    })
  );
  assert.equal(response.status, 413);
  assert.equal(f.calls.length, 0);
});
test('deadline bounds Auth and no late verification can trigger forwarding', async () => {
  let release!: (user: { id: string; confirmed: boolean }) => void;
  const f = fixture({
    timeoutMs: 10,
    verifyUser: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  });
  assert.equal((await f.handler(request())).status, 504);
  release({ id, confirmed: true });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(f.calls.length, 0);
});
const signupCheckPath = '/api/auth/check-password-breach';
const sample = 'synthetic-signup-check-only!';
const signupCheck = (data: object, path = signupCheckPath) =>
  new Request(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
  });

const approved = {
  checked: true,
  isBreached: false,
  authUrl: 'https://ukrjudtlvapiajkjbcrd.supabase.co',
  ticket: 'Mw1!' + 'a'.repeat(64),
};
const signup = { password: sample, signupEmail: 'fixture@example.invalid' };
test('signup only goes to the pinned broker without caller headers or response diagnostics', async () => {
  const f = fixture({
    fetch: async (url, init) => {
      assert.equal(
        String(url),
        'https://www.mintenance.co.uk' + signupCheckPath
      );
      assert.equal(init?.redirect, 'error');
      assert.deepEqual(JSON.parse(String(init?.body)), signup);
      assert.deepEqual(
        [...new Headers(init?.headers).keys()],
        ['content-type', 'x-vercel-protection-bypass']
      );
      return Response.json(
        { ...approved, diagnostics: 'private' },
        { headers: { 'set-cookie': 'private' } }
      );
    },
  });
  const req = signupCheck(signup);
  req.headers.set('authorization', 'Bearer caller');
  req.headers.set('cookie', 'caller');
  const result = await f.handler(req);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), approved);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal(result.headers.has('set-cookie'), false);
  assert.equal(f.verifications(), 0);
});
test('no tickets for a mismatched project, unchecked response or incomplete approval', async () => {
  for (const data of [
    { ...approved, authUrl: 'https://other.invalid' },
    { ...approved, checked: false },
    { ...approved, ticket: 'malformed' },
    {},
  ]) {
    const f = fixture({ fetch: async () => Response.json(data) });
    assert.equal((await f.handler(signupCheck(signup))).status, 503);
  }
  const f = fixture({
    fetch: async () =>
      Response.json(
        { error: { message: 'appeared in a data breach: private' } },
        { status: 400 }
      ),
  });
  const r = await f.handler(signupCheck(signup));
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error.message, 'appeared in a data breach');
});
test('reset requires approved account and matching bearer and strips all extras', async () => {
  const path = '/api/auth/reset-password';
  const req = (accessToken = 'user.jwt.token', suffix = '') =>
    request(path + suffix, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        password: sample,
        accessToken,
        refreshToken: 'fixture',
      }),
    });
  let sent = 0;
  const f = fixture({
    fetch: async () => {
      sent++;
      return Response.json({ success: true, diagnostic: 'private' });
    },
  });
  assert.equal((await f.handler(signupCheck({}, path))).status, 401);
  assert.equal((await f.handler(req('wrong'))).status, 400);
  assert.equal((await f.handler(req(undefined, '?x'))).status, 403);
  assert.equal(
    (
      await fixture({
        verifyUser: async () => ({ id, confirmed: true, betaApproved: false }),
      }).handler(req())
    ).status,
    403
  );
  assert.equal(sent, 0);
  assert.deepEqual(await (await f.handler(req())).json(), { success: true });
  assert.equal(sent, 1);
});

test('production compatibility sends only the checked decision for this project', async () => {
  const expected = {
    checked: true,
    isBreached: false,
    authUrl: approved.authUrl,
  };
  const mode = 'compatibility';
  const f = fixture({
    limitAuthToPasswordRollout: true,
    fetch: async () => Response.json({ ...expected, mode, extra: 'private' }),
  });
  assert.deepEqual(await (await f.handler(signupCheck(signup))).json(), {
    ...expected,
    mode,
  });
  for (const invalid of [
    { ...approved, mode },
    { ...expected, mode, authUrl: 'https://other.invalid' },
    { ...expected, mode, checked: false },
  ]) {
    const fail = fixture({ fetch: async () => Response.json(invalid) });
    assert.equal((await fail.handler(signupCheck(signup))).status, 503);
  }
  assert.equal((await f.handler(request('/api/auth/mfa/status'))).status, 403);
  assert.equal(
    (
      await f.handler(
        request('/api/auth/post-signup-reconciliation', { method: 'POST' })
      )
    ).status,
    403
  );
  assert.equal(
    (await f.handler(request('/api/auth/reset-password', { method: 'GET' })))
      .status,
    403
  );
});
