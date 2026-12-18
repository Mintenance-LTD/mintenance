const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkHostedAuth } = require('./verify-hosted-auth.cjs');
const config = {
  key: 'synthetic',
  url: 'https://ukrjudtlvapiajkjbcrd.supabase.co',
};
test('queries the pinned production guard without sending any password', async () => {
  await checkHostedAuth({
    ...config,
    request: async (url, options) => {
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
