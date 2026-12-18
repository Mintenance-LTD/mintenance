const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  checkRelease,
  requiredMigrations,
  verifyApplied,
  verifySecurity,
  digest,
} = require('./check-release-migrations.cjs');
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mint-release-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'supabase/migrations'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'supabase/migrations/001_old.sql'),
    'SELECT 1;\n'
  );
  fs.writeFileSync(
    path.join(root, 'supabase/migrations/002_new.sql'),
    'SELECT 2;\n'
  );
  fs.writeFileSync(
    path.join(root, 'supabase/release-baseline.json'),
    JSON.stringify({
      files: { '001_old.sql': digest('SELECT 1;\n') },
      required: [],
    })
  );
  return root;
}
const production = {
  VERCEL_ENV: 'production',
  NEXT_PUBLIC_SUPABASE_URL: 'https://ukrjudtlvapiajkjbcrd.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
};
test('new and backdated files require recorded migrations', (t) => {
  const root = fixture(t);
  fs.writeFileSync(
    path.join(root, 'supabase/migrations/000_backdated.sql'),
    'SELECT 3;'
  );
  assert.deepEqual(
    requiredMigrations(root).map((x) => x.name),
    ['backdated', 'new']
  );
  assert.throws(() => verifyApplied(requiredMigrations(root), []), /missing/);
});
test('changed or removed historical files stop a release', (t) => {
  const root = fixture(t);
  fs.writeFileSync(
    path.join(root, 'supabase/migrations/001_old.sql'),
    'SELECT 99;'
  );
  assert.throws(() => requiredMigrations(root), /changed/);
  fs.unlinkSync(path.join(root, 'supabase/migrations/001_old.sql'));
  assert.throws(() => requiredMigrations(root), /removed/);
});
test('new migration absent from database prevents production build', async (t) => {
  await assert.rejects(
    checkRelease({
      root: fixture(t),
      env: production,
      request: async () => new Response('[]'),
    }),
    /missing/
  );
});
test('unavailable, malformed and rejected database checks fail closed', async (t) => {
  const root = fixture(t);
  for (const request of [
    async () => {
      throw Error('network unavailable');
    },
    async () => new Response('{}'),
    async () => new Response('denied', { status: 403 }),
  ])
    await assert.rejects(checkRelease({ root, env: production, request }));
});
test('production cannot skip with a false opt-in; missing secrets fail', async (t) => {
  await assert.rejects(
    checkRelease({
      root: fixture(t),
      env: {
        ...production,
        REQUIRE_SCHEMA_CHECK: 'false',
        SUPABASE_SERVICE_ROLE_KEY: '',
      },
    }),
    /credential/
  );
});
test('production refuses staging and credentials are never sent to a different host', async (t) => {
  for (const url of [
    'https://pzothyoipifjwnypzcuv.supabase.co',
    'https://evil.invalid',
    'https://ukrjudtlvapiajkjbcrd.supabase.co@evil.invalid',
  ]) {
    await assert.rejects(
      checkRelease({
        root: fixture(t),
        env: { ...production, NEXT_PUBLIC_SUPABASE_URL: url },
        request: () => assert.fail('must not fetch'),
      }),
      /target mismatch/
    );
  }
});
test('successful preflight uses a bounded nonredirecting service-only request', async (t) => {
  const root = fixture(t);
  const result = await checkRelease({
    root,
    env: production,
    request: async (url, options) => {
      assert.equal(url.origin, production.NEXT_PUBLIC_SUPABASE_URL);
      assert.equal(options.redirect, 'error');
      assert.equal(options.method, 'POST');
      assert.equal(options.headers.apikey, 'test-service-key');
      assert.ok(options.signal);
      return new Response(
        JSON.stringify(
          url.pathname.endsWith('release_security_status')
            ? {
                jobs_rls: true,
                job_updates: true,
                message_inserts: true,
                private_storage: true,
                private_rpc: true,
                visit_conflicts: true,
              }
            : [{ version: '002', name: 'new' }]
        )
      );
    },
  });
  assert.equal(result.checked, 1);
});
test('security preflight requires every control to pass', () => {
  assert.throws(
    () => verifySecurity({ jobs_rls: false, visit_conflicts: true }),
    /jobs_rls/
  );
  assert.throws(() => verifySecurity(null), /private_storage/);
});
test('MCP timestamp alias accepted only with an unambiguous exact name', () => {
  const required = [{ version: '002', name: 'new' }];
  assert.equal(verifyApplied(required, [{ version: '003', name: 'new' }]), 1);
  assert.throws(
    () => verifyApplied(required, [{ version: '002', name: 'other' }]),
    /missing/
  );
  assert.throws(
    () =>
      verifyApplied(required, [
        { version: '003', name: 'new' },
        { version: '004', name: 'new' },
      ]),
    /missing/
  );
});
test('local/ordinary preview builds do not receive production database credentials', async () => {
  assert.deepEqual(
    await checkRelease({ env: {}, request: () => assert.fail() }),
    { skipped: true }
  );
});
test('repository migration baseline and new files are valid', () => {
  const required = requiredMigrations(path.resolve(__dirname, '..'));
  assert.ok(required.some((x) => x.name === 'release_migration_gate'));
  assert.ok(required.some((x) => x.name === 'stripe_chargeback_journal'));
});

test('only staging accepts reviewed bundles with every pinned record', async () => {
  const root = path.resolve(__dirname, '..');
  const batches = require('./release-staging-batches.json');
  const files = new Set(batches.flatMap((batch) => Object.keys(batch.files)));
  const required = requiredMigrations(root);
  const records = batches.flatMap((batch) => batch.records);
  const rows = [
    ...required.filter((r) => !files.has(r.version + '_' + r.name + '.sql')),
    ...records.filter(
      (r, i) =>
        records.findIndex((b) => b.name === r.name) === i &&
        !required.some((item) => item.name === r.name)
    ),
  ].map((r) => records.find((b) => b.name === r.name) ?? r);
  const request = async (url) =>
    Response.json(
      url.pathname.endsWith('release_security_status')
        ? {
            jobs_rls: true,
            job_updates: true,
            message_inserts: true,
            private_storage: true,
            private_rpc: true,
            visit_conflicts: true,
          }
        : rows
    );
  const env = {
    ...production,
    VERCEL_ENV: 'preview',
    REQUIRE_SCHEMA_CHECK: 'true',
    NEXT_PUBLIC_SUPABASE_URL: 'https://pzothyoipifjwnypzcuv.supabase.co',
  };
  assert.equal(
    (await checkRelease({ root, env, request })).checked,
    required.length
  );
  await assert.rejects(
    checkRelease({ root, env: production, request }),
    /missing/
  );
  for (const record of records) {
    const wrong = rows.map((row) =>
      row.name === record.name ? { ...row, version: '999' } : row
    );
    assert.throws(() => verifyApplied(required, wrong, root), /missing/);
  }
  assert.throws(
    () =>
      verifyApplied(
        [...required, { version: '001', name: 'unreviewed' }],
        rows,
        root
      ),
    /unreviewed/
  );
});
test('staging batch coverage requires the reviewed source content', (t) => {
  const root = fixture(t);
  const [batch] = require('./release-staging-batches.json');
  const file = Object.keys(batch.files)[0];
  fs.writeFileSync(path.join(root, 'supabase/migrations', file), 'SELECT 1;');
  assert.throws(
    () => verifyApplied(requiredMigrations(root), batch.records, root),
    /source changed/
  );
});
