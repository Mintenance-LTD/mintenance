const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkHostedAuth } = require('./verify-hosted-auth.cjs');

test('checks the production auth setting with a bounded read-only request', async () => {
  await checkHostedAuth({
    token: 'synthetic',
    request: async (url, options) => {
      assert.equal(
        url,
        'https://api.supabase.com/v1/projects/ukrjudtlvapiajkjbcrd/config/auth'
      );
      assert.equal(options.method, undefined);
      assert.equal(options.redirect, 'error');
      assert.ok(options.signal);
      return new Response(JSON.stringify({ password_hibp_enabled: true }));
    },
  });
});

test('blocks missing credentials, disabled settings and unavailable config', async () => {
  await assert.rejects(checkHostedAuth(), /credential/);
  await assert.rejects(
    checkHostedAuth({
      token: 'synthetic',
      request: async () =>
        new Response(JSON.stringify({ password_hibp_enabled: false })),
    }),
    /leaked-password protection/
  );
  await assert.rejects(
    checkHostedAuth({
      token: 'synthetic',
      request: async () => new Response('denied', { status: 403 }),
    }),
    /could not be checked/
  );
});
