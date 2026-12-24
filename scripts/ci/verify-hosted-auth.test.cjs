const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  required,
  duties,
  checkStage,
} = require('./public-release-evidence.cjs');
test('public release needs strict enforcement, current evidence, distinct cover, and measured recovery', () => {
  const sha = 'a'.repeat(40);
  const evidence = {
    commit: sha,
    checks: Object.fromEntries(
      required.map((name) => [
        name,
        {
          at: new Date().toISOString(),
          reviewer: 'review-1',
          result: 'passed',
          record: 'check-' + name,
        },
      ])
    ),
    owners: Object.fromEntries(
      duties.map((name) => [name, { primary: 'duty-1', backup: 'duty-2' }])
    ),
    minimumClient: { ios: '1.0.0', android: '1.0.0' },
    rpoMinutes: { target: 60, observed: 5 },
    rtoMinutes: { target: 120, observed: 15 },
  };
  const check = (change = {}, mode = 'strict') =>
    checkStage(mode, {
      MINTENANCE_RELEASE_STAGE: 'public',
      GITHUB_SHA: sha,
      PUBLIC_RELEASE_EVIDENCE: JSON.stringify({ ...evidence, ...change }),
    });
  check();
  checkStage('compatibility', { MINTENANCE_RELEASE_STAGE: 'beta' });
  assert.throws(() => check({}, 'compatibility'), /strict/);
  assert.throws(() => check({ commit: 'b'.repeat(40) }), /matching commit/);
  assert.throws(
    () => check({ rpoMinutes: { target: 2, observed: 9 } }),
    /rpoMinutes/
  );
  assert.throws(
    () =>
      check({
        owners: {
          ...evidence.owners,
          privacy: { primary: 'duty-1', backup: 'duty-1' },
        },
      }),
    /privacy cover/
  );
  for (const key of required) {
    assert.throws(
      () => check({ checks: { ...evidence.checks, [key]: undefined } }),
      /blocked/
    );
  }
  evidence.checks.alertReceived.at = '2020-01-01';
  assert.throws(() => check(), /alertReceived/);
  assert.throws(
    () => checkStage('strict', { MINTENANCE_RELEASE_STAGE: 'open' }),
    /Unknown/
  );
});
const {
  checkHostedAuth,
  checkBreachService,
} = require('./verify-hosted-auth.cjs');
const config = {
  key: 'synthetic',
  url: 'https://ukrjudtlvapiajkjbcrd.supabase.co',
};
test('queries the pinned production guard without sending any password', async () => {
  await checkHostedAuth({
    ...config,
    request: async (url, options) => {
      if (url === config.url + '/rest/v1/rpc/password_write_mode')
        return Response.json('strict');
      assert.equal(url, config.url + '/rest/v1/rpc/password_guard_ready');
      assert.equal(options.method, 'POST');
      assert.equal(options.body, '{}');
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      assert.equal(options.headers.apikey, config.key);
      assert.ok(options.signal);
      return new Response('true');
    },
  });
});
test('never sends credentials to another project or to a redirected destination', async () => {
  await assert.rejects(checkHostedAuth(), /credential/);
  for (const url of [
    undefined,
    'https://pzothyoipifjwnypzcuv.supabase.co',
    config.url + '.invalid',
  ]) {
    await assert.rejects(
      checkHostedAuth({ ...config, url, request: () => assert.fail() }),
      /target mismatch/
    );
  }
  await assert.rejects(
    checkHostedAuth({
      ...config,
      request: async () => ({
        redirected: true,
        status: 200,
        json: async () => true,
      }),
    }),
    /unverified/
  );
});
test('blocks disabled, missing and malformed guards and transport failures', async () => {
  for (const body of [
    'false',
    'null',
    '"true"',
    '{}',
    'invalid',
    '{"password_hibp_enabled":true}',
  ]) {
    await assert.rejects(
      checkHostedAuth({ ...config, request: async () => new Response(body) }),
      /unverified/
    );
  }
  await assert.rejects(
    checkHostedAuth({
      ...config,
      request: async () => new Response('true', { status: 403 }),
    }),
    /unverified/
  );
  await assert.rejects(
    checkHostedAuth({
      ...config,
      request: async () => {
        throw new Error('offline');
      },
    }),
    /offline/
  );
});

test('compatibility requires independent positive operator consent and strict disabled', async () => {
  for (const [strict, mode] of [
    [false, 'compatibility'],
    [true, 'compatibility'],
    [false, 'strict'],
    [false, 'unavailable'],
    [null, 'compatibility'],
    [true, null],
  ]) {
    const run = () =>
      checkHostedAuth({
        ...config,
        request: async (url) =>
          Response.json(url.endsWith('password_write_mode') ? mode : strict),
      });
    if (strict === false && mode === 'compatibility')
      assert.equal(await run(), 'compatibility');
    else await assert.rejects(run(), /unverified/);
  }
});
test('checks the public range vector without forwarding database credentials', async () => {
  await checkBreachService(async (url, opts) => {
    assert.equal(url, 'https://api.pwnedpasswords.com/range/5BAA6');
    assert.deepEqual(Object.keys(opts.headers), ['User-Agent', 'Add-Padding']);
    assert.equal(opts.redirect, 'error');
    return new Response('1E4C9B93F3F0682250B6CF8331B7EE68FD8:1000\r\n');
  });
  await assert.rejects(
    checkBreachService(async () => new Response('unavailable'))
  );
});
