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
  id: '00000000-0000-4000-8000-000000000001',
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
  const logs = [];
  const result = verifyMobileAvailability(
    { ...env, ...data },
    async (url, init) => {
      calls.push({ url, ...init });
      const reply = responses[calls.length - 1];
      if (reply instanceof Error) throw reply;
      if (reply instanceof Response) return reply;
      return Response.json(reply);
    },
    (line) => logs.push(line)
  );
  return { calls, logs, result };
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
  assert.match(
    workflow,
    /synthetic_photo:\n        description: [^\n]+\n        type: boolean\n        default: false/
  );
  assert.match(
    job,
    /QA_MOBILE_ONLY: \$\{\{ inputs.mobile_availability_only \}\}/
  );
  assert.match(job, /QA_SYNTHETIC_PHOTO: \$\{\{ inputs.synthetic_photo \}\}/);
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

const optIn = {
  QA_MOBILE_ONLY: 'true',
  QA_SYNTHETIC_PHOTO: 'true',
  GITHUB_RUN_ATTEMPT: '1',
};
const signed =
  origin +
  '/storage/v1/object/sign/assessment-photos/quick-ai/' +
  user.id +
  '/1700000000000-0.png?token=redacted.token.test';
const upload = (values = {}) =>
  Response.json(
    { stored: 1, skipped: [], urls: [signed], ...values },
    { status: 201 }
  );
const assessmentId = '00000000-0000-4000-8000-000000000002';
const observation = {
  scope: 'visible_region',
  outcome: 'no_visible_defect',
  observations: [],
  crackPresent: false,
  limitations: [],
};
const analysis = {
  assessmentId,
  protocol: 'observation-only-v1',
  diagnosisStatus: 'not_established',
  visualEvidence: {
    version: 'visible-evidence-v1',
    diagnosisStatus: 'not_established',
    photos: [{ photoIndex: 0, model: 'openai/gpt-4o-mini', observation }],
  },
};
const saved = {
  id: assessmentId,
  isComplete: true,
  isFailed: false,
  processingStatus: 'ready',
  requiresRecapture: false,
  assessment: { damageType: null, confidence: null, data: analysis },
  images: [
    { image_index: 0, image_url: signed.replace('redacted', 're-signed') },
  ],
};
const readChecks = [session, profile, features, prefs];

test('requires both explicit flags and first attempt before synthetic submission', async () => {
  for (const bad of [
    { QA_MOBILE_ONLY: undefined },
    { QA_MOBILE_ONLY: 'false' },
    { GITHUB_RUN_ATTEMPT: '2' },
    { GITHUB_RUN_ATTEMPT: undefined },
    { QA_EXPECTED_BUILD: '' },
  ]) {
    const { result, calls } = run({ ...optIn, ...bad });
    await assert.rejects(result, /configuration/);
    assert.deepEqual(calls, []);
  }
  for (const flag of [undefined, 'false', '1']) {
    const { result, calls } = run({ ...optIn, QA_SYNTHETIC_PHOTO: flag });
    await result;
    assert.equal(calls.length, 4);
  }
  const { result, calls } = run(optIn, [
    session,
    profile,
    features,
    { user_id: 'other' },
  ]);
  await assert.rejects(result, /owner/);
  assert.equal(calls.length, 4);
});

test('one generated photo, explicit consent and one matching saved status through the relay', async () => {
  const { calls, result, logs } = run(optIn, [
    ...readChecks,
    upload(),
    analysis,
    saved,
  ]);
  await result;
  assert.deepEqual(
    calls.slice(4).map((c) => [c.method, c.url]),
    [
      ['POST', relay + 'assessments/photo-upload'],
      ['POST', relay + 'building-surveyor/assess'],
      ['GET', relay + 'assessments/' + assessmentId + '/status'],
    ]
  );
  for (const c of calls.slice(4)) {
    assert.equal(c.redirect, 'error');
    assert.equal(c.cache, 'no-store');
    assert.equal(c.headers.Authorization, 'Bearer synthetic-bearer');
    assert.ok(c.signal instanceof AbortSignal);
  }
  const form = calls[4].body;
  assert.deepEqual([...form.keys()], ['photos']);
  assert.equal(form.get('photos').type, 'image/png');
  const bytes = Buffer.from(await form.get('photos').arrayBuffer());
  assert.ok(
    bytes.equals(require('./qa-mobile-availability-wall.cjs').masonryPng())
  );
  assert.ok(bytes.length < 1024 * 1024);
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  const { crc32, inflateSync } = require('node:zlib');
  let i = 8;
  for (const tag of ['IHDR', 'IDAT', 'IEND']) {
    const end = i + 8 + bytes.readUInt32BE(i);
    assert.equal(bytes.toString('ascii', i + 4, i + 8), tag);
    assert.equal(bytes.readUInt32BE(end), crc32(bytes.subarray(i + 4, end)));
    if (tag === 'IDAT') {
      const pixels = inflateSync(bytes.subarray(i + 8, end));
      assert.equal(pixels.length, (1 + 720 * 3) * 512);
      assert.ok(new Set(pixels).size > 100);
    }
    i = end + 4;
  }
  assert.equal(i, bytes.length);
  assert.deepEqual(JSON.parse(calls[5].body), {
    imageUrls: [signed],
    domain: 'building',
    analysisConsent: 'quick-photos-v1',
  });
  assert.equal(calls[6].body, undefined);
  assert.deepEqual(logs.slice(-7), [
    'photo upload started',
    'photo upload HTTP 201',
    'photo analysis started',
    'photo analysis HTTP 200',
    'photo status started',
    'photo status HTTP 200',
    'Photo observation and saved status verified',
  ]);
  assert.doesNotMatch(
    logs.join(' '),
    /00000|token|Bearer|@|https|redacted|no_visible/i
  );
});

test('rejects wrong or ambiguous uploads before sending any image to analysis', async () => {
  for (const bad of [
    { stored: 2 },
    { skipped: [0] },
    { urls: [signed, signed] },
    ...[
      signed.replace(origin, 'https://example.test'),
      signed.replace('assessment-photos', 'job-photos'),
      signed.replace(user.id, assessmentId),
      signed.replace('quick-ai', 'assessments'),
      signed.replace('-0.png', '-1.png'),
      signed.split('?')[0],
      signed + '&test=1',
      signed + '#x',
      signed.replace('1700000000000', '../1700000000000'),
    ].map((url) => ({ urls: [url] })),
  ]) {
    const { result, calls } = run(optIn, [...readChecks, upload(bad)]);
    await assert.rejects(result, /photo upload/);
    assert.equal(calls.length, 5);
  }
});

test('only explicit insufficient evidence is a valid 422, with no lookup or retry', async () => {
  const recapture = Response.json(
    {
      outcome: 'insufficient_evidence',
      code: 'INSUFFICIENT_EVIDENCE',
      requiresRecapture: true,
      assessment: null,
    },
    { status: 422 }
  );
  const { result, calls, logs } = run(optIn, [
    ...readChecks,
    upload(),
    recapture,
  ]);
  await result;
  assert.equal(calls.length, 6);
  assert.equal(logs.at(-1), 'Photo recapture requested');
});

test('never retries, prints a signed URL, or accepts an invalid or mismatched assessment', async () => {
  for (const replies of [
    [new Error(signed)],
    [new Response(null, { status: 307, headers: { Location: signed } })],
    [upload(), new Error(signed)],
    [upload(), Response.json({ error: signed }, { status: 422 })],
    [upload(), new Response(signed, { status: 504 })],
    [upload(), { ...analysis, cached: true }],
    [upload(), { ...analysis, assessmentId: '../wrong' }],
    [upload(), { ...analysis, visualEvidence: null }],
    [upload(), analysis, { ...saved, isFailed: true }],
    [upload(), analysis, { ...saved, images: [] }],
    [upload(), analysis, { ...saved, id: user.id }],
    [
      upload(),
      analysis,
      { ...saved, assessment: { ...saved.assessment, data: {} } },
    ],
  ]) {
    const { result, calls, logs } = run(optIn, [...readChecks, ...replies]);
    await assert.rejects(result, (error) => {
      assert.doesNotMatch(
        [error.message, ...logs].join(' '),
        /00000|token|Bearer|@|https|redacted|no_visible/i
      );
      return true;
    });
    assert.equal(calls.length, 4 + replies.length);
    assert.ok(logs.includes('photo upload started'));
    if (replies.length > 1) assert.ok(logs.includes('photo analysis started'));
  }
});
