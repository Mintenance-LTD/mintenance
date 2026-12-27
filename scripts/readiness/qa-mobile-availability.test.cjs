'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { verifyMobileAvailability } = require('./qa-mobile-availability.cjs');

const project = 'pzothyoipifjwnypzcuv';
const origin = 'https://' + project + '.supabase.co';
const relay = origin + '/functions/v1/mobile-api-relay/api/';
const env = {
  GITHUB_ACTIONS: 'true',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REPOSITORY: 'Mintenance-LTD/mintenance',
  GITHUB_REF: 'refs/heads/qa/readiness-20261224',
  RUNNER_ENVIRONMENT: 'github-hosted',
  RUNNER_OS: 'Linux',
  QA_EXPECTED_BUILD: '1'.repeat(40),
  EXPO_PUBLIC_SUPABASE_URL_STAGING: origin,
  EXPO_PUBLIC_SUPABASE_ANON_KEY_STAGING: 'sb_publishable_' + 'x'.repeat(18),
  MOBILE_E2E_HOMEOWNER_EMAIL: 'synthetic@example.test',
  MOBILE_E2E_HOMEOWNER_PASSWORD: 'synthetic-password',
};
const user = {
  id: 'fixture-owner',
  email: env.MOBILE_E2E_HOMEOWNER_EMAIL,
  role: 'authenticated',
  email_confirmed_at: '2026-01-01T00:00:00Z',
  user_metadata: { role: 'homeowner' },
};
const session = {
  user,
  access_token: 'synthetic-bearer',
  refresh_token: 'not-used',
};
const profile = { profile: { id: user.id, role: 'homeowner' } };
const features = { photoChecksEnabled: true, walkthroughEnabled: false };
const prefs = { user_id: user.id, push_enabled: false };
const legacyKey = (role, ref) =>
  'header.' +
  Buffer.from(JSON.stringify({ role, ref })).toString('base64url') +
  '.signature';

function run(data = {}, responses = [session, profile, features, prefs]) {
  const calls = [];
  const result = verifyMobileAvailability(
    { ...env, ...data },
    async (url, init) => {
      calls.push({ url, ...init });
      const reply = responses[calls.length - 1];
      if (reply instanceof Error) throw reply;
      if (reply instanceof Response) return reply;
      return Response.json(reply);
    }
  );
  return { calls, result };
}

test('one password sign-in and only the three approved mobile GETs', async () => {
  const { calls, result } = run();
  assert.equal(await result, undefined);
  assert.deepEqual(
    calls.map((c) => [c.method, c.url]),
    [
      ['POST', origin + '/auth/v1/token?grant_type=password'],
      ['GET', relay + 'users/profile'],
      ['GET', relay + 'assessments/availability'],
      ['GET', relay + 'user/notification-preferences'],
    ]
  );
  assert.equal(
    calls[0].headers.apikey,
    env.EXPO_PUBLIC_SUPABASE_ANON_KEY_STAGING
  );
  assert.deepEqual(JSON.parse(calls[0].body), {
    email: user.email,
    password: env.MOBILE_E2E_HOMEOWNER_PASSWORD,
  });
  for (const call of calls) {
    assert.equal(call.redirect, 'error');
    assert.equal(call.cache, 'no-store');
    assert.ok(call.signal instanceof AbortSignal);
  }
  for (const call of calls.slice(1)) {
    assert.deepEqual(call.headers, {
      Authorization: 'Bearer synthetic-bearer',
    });
    assert.equal(call.body, undefined);
  }
  await run({
    EXPO_PUBLIC_SUPABASE_ANON_KEY_STAGING: legacyKey('anon', project),
  }).result;
});

test('rejects wrong runner, revision, project, role or missing credentials before login', async () => {
  for (const bad of [
    { GITHUB_ACTIONS: '' },
    { GITHUB_EVENT_NAME: 'push' },
    { GITHUB_REPOSITORY: 'other/fork' },
    { GITHUB_REF: 'refs/heads/main' },
    { RUNNER_ENVIRONMENT: 'self-hosted' },
    { RUNNER_OS: 'Windows' },
    { QA_EXPECTED_BUILD: '' },
    { QA_EXPECTED_BUILD: 'not-sha' },
    { EXPO_PUBLIC_SUPABASE_URL_STAGING: origin + '.invalid' },
    { EXPO_PUBLIC_SUPABASE_ANON_KEY_STAGING: legacyKey('anon', 'another') },
    {
      EXPO_PUBLIC_SUPABASE_ANON_KEY_STAGING: legacyKey('service_role', project),
    },
    { EXPO_PUBLIC_SUPABASE_ANON_KEY_STAGING: 'sb_secret_not-allowed' },
    { MOBILE_E2E_HOMEOWNER_EMAIL: '' },
    { MOBILE_E2E_HOMEOWNER_PASSWORD: '' },
  ]) {
    const { calls, result } = run(bad);
    await assert.rejects(result, /configuration/);
    assert.deepEqual(calls, []);
  }
});

test('never forwards an unconfirmed, wrong-role or different-account session', async () => {
  for (const other of [
    { role: 'service_role' },
    { email: 'someone@example.test' },
    { email_confirmed_at: null },
    { user_metadata: { role: 'contractor' } },
    { app_metadata: { role: 'admin' } },
  ]) {
    const { calls, result } = run({}, [
      { ...session, user: { ...user, ...other } },
    ]);
    await assert.rejects(result, /homeowner session/);
    assert.equal(calls.length, 1);
  }
});

test('older accounts require a matching authoritative profile even without role metadata', async () => {
  const older = { ...session, user: { ...user, user_metadata: {} } };
  await run({}, [older, profile, features, prefs]).result;
  for (const bad of [
    { id: 'foreign', role: 'homeowner' },
    { id: user.id, role: 'contractor' },
  ]) {
    const { calls, result } = run({}, [older, { profile: bad }]);
    await assert.rejects(result, /homeowner profile/);
    assert.equal(calls.length, 2);
  }
});

test('does not follow redirects, disclose a response, retry failed requests or accept incorrect capabilities', async () => {
  for (const replies of [
    [new Error('synthetic-password')],
    [new Response('synthetic-password', { status: 401 })],
    [
      session,
      new Response(null, {
        status: 302,
        headers: { Location: 'https://example.test' },
      }),
    ],
    [
      session,
      profile,
      { photoChecksEnabled: false, walkthroughEnabled: false },
    ],
    [session, profile, { photoChecksEnabled: true, walkthroughEnabled: true }],
    [session, profile, { photoChecksEnabled: true }],
    [
      session,
      profile,
      features,
      new Response('synthetic-bearer', { status: 500 }),
    ],
    [
      session,
      profile,
      features,
      new Response('synthetic-bearer', { status: 200 }),
    ],
    [session, profile, features, { user_id: 'other' }],
  ]) {
    const { calls, result } = run({}, replies);
    await assert.rejects(result, (error) => {
      assert.doesNotMatch(error.message, /synthetic|@|bearer|password|other/i);
      return true;
    });
    assert.equal(calls.length, replies.length);
  }
});

test('independent mobile job uses the protected dispatch gate and only four existing secrets', () => {
  const workflow = fs
    .readFileSync(
      path.resolve(__dirname, '../../.github/workflows/e2e-tests.yml'),
      'utf8'
    )
    .replaceAll('\r', '');
  const job = workflow
    .split('  qa-mobile-availability:\n')[1]
    .split('\n  e2e-tests:\n')[0];
  const browserGate = workflow
    .split('  existing-accounts:\n')[1]
    .split('\n')[0];
  assert.equal(
    job.split('\n')[0] + ' && !inputs.mobile_availability_only',
    browserGate
  );
  assert.match(job, /permissions:\n      contents: read/);
  assert.deepEqual(
    [...job.matchAll(/secrets\.([A-Z_0-9]+)/g)].map((m) => m[1]).sort(),
    [
      'EXPO_PUBLIC_SUPABASE_ANON_KEY_STAGING',
      'EXPO_PUBLIC_SUPABASE_URL_STAGING',
      'MOBILE_E2E_HOMEOWNER_EMAIL',
      'MOBILE_E2E_HOMEOWNER_PASSWORD',
    ]
  );
  assert.doesNotMatch(job, /needs:|npm |vercel|upload-artifact/i);
  assert.match(
    job,
    /run: node scripts\/readiness\/qa-mobile-availability\.cjs/
  );
});
