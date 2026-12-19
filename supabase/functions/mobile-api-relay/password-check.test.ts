import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMobileRelay } from './handler.ts';

const origin = 'https://example.supabase.co';
const path = '/mobile-api-relay/api/auth/check-password-breach';
const sample = 'SyntheticTest!23';
const hash = '3803E237E7264FB335A3919809D1BB904181D3CB';
const padding = Array.from(
  { length: 800 },
  (_, i) => i.toString(16).padStart(35, '0') + ':0'
).join('\r\n');
const good = 'A'.repeat(35) + ':1\r\n' + padding;
const user = '11111111-1111-4111-8111-111111111111';
const post = (
  data: unknown = { password: sample },
  pathname = path,
  headers = {}
) =>
  new Request(origin + pathname, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(data),
  });
function fixture(response: () => Response = () => new Response(good)) {
  const calls: { url: string; init: RequestInit }[] = [];
  let verified = 0;
  const serve = createMobileRelay({
    bypassSecret: 'synthetic-only',
    allowedUserIds: [user],
    verifyUser: async (token) => {
      verified++;
      return token === 'valid'
        ? { id: user, confirmed: true, betaApproved: true }
        : null;
    },
    fetch: (async (u: RequestInfo | URL, init: RequestInit = {}) => {
      calls.push({ url: String(u), init });
      return response();
    }) as typeof fetch,
  });
  return { calls, serve, verified: () => verified };
}
test('public preflight sends only a hash prefix and returns the legacy result', async () => {
  const f = fixture(() => new Response(hash.slice(5) + ':6\r\n' + padding));
  const result = await f.serve(
    post({ password: sample }, path, {
      authorization: 'Bearer secret',
      cookie: 'private',
      'x-vercel-protection-bypass': 'private',
    })
  );
  assert.equal(f.verified(), 0);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await result.json(), {
    checked: true,
    isBreached: true,
    occurrences: 6,
  });
  assert.equal(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assert.equal(url, 'https://api.pwnedpasswords.com/range/' + hash.slice(0, 5));
  assert.deepEqual(init.headers, {
    'Add-Padding': 'true',
    'User-Agent': 'Mintenance-Security-Check',
  });
  assert.equal(init.redirect, 'error');
  assert.equal(init.body, undefined);
});
test('anonymous users can check a password without a session or beta credentials in the client', async () => {
  const f = fixture();
  const result = await f.serve(
    post({ password: sample }, '/functions/v1' + path)
  );
  assert.deepEqual(await result.json(), {
    checked: true,
    isBreached: false,
    occurrences: null,
  });
  assert.equal(f.verified(), 0);
});
test('rejects invalid payloads, methods, queries, nested routes and non-JSON', async () => {
  const f = fixture();
  for (const data of [
    null,
    {},
    { password: sample, signupEmail: 'test@example.invalid', extra: true },
    { password: 'x'.repeat(3000) },
    { password: 'é'.repeat(37) },
    { password: 'x\0y' },
    { password: '' },
  ]) {
    assert.ok((await f.serve(post(data))).status >= 400);
  }
  for (const p of [
    path + '/more',
    path + '?foo=1',
    path + '/',
    path + '%2fmore',
    '/mobile-api-relay/api/auth/reset-password',
  ]) {
    assert.ok((await f.serve(post(undefined, p))).status >= 400);
  }
  assert.equal((await f.serve(new Request(origin + path))).status, 405);
  assert.equal(
    (await f.serve(post(undefined, path, { 'content-type': 'text/plain' })))
      .status,
    415
  );
  assert.equal(f.calls.length, 0);
});
test('no clean result on invalid responses, incomplete or unavailable ranges', async () => {
  for (const reply of [
    () => new Response(padding),
    () => new Response(good + '\n' + 'A'.repeat(35) + ':1'),
    () => new Response('A'.repeat(35) + ':1'),
    () => new Response(good, { status: 206 }),
    () => new Response('invalid'),
    () => {
      throw Error('offline');
    },
  ]) {
    const res = await fixture(reply).serve(post());
    assert.equal(res.status, 503);
    assert.equal((await res.json()).checked, undefined);
  }
});
test('limits preflight volume', async () => {
  const f = fixture();
  for (let i = 0; i < 20; i++)
    assert.equal((await f.serve(post())).status, 200);
  assert.equal((await f.serve(post())).status, 429);
  assert.equal(f.calls.length, 20);
});
test('private routes still require online user verification', async () => {
  const f = fixture(() => Response.json({ ok: true }));
  const p = origin + '/mobile-api-relay/api/users/profile';
  assert.equal((await f.serve(new Request(p))).status, 401);
  assert.equal(
    (
      await f.serve(
        new Request(p, { headers: { authorization: 'Bearer invalid' } })
      )
    ).status,
    401
  );
  assert.equal(f.calls.length, 0);
  assert.equal(
    (
      await f.serve(
        new Request(p, { headers: { authorization: 'Bearer valid' } })
      )
    ).status,
    200
  );
  assert.equal(f.calls.length, 1);
  assert.equal(f.verified(), 2);
});
