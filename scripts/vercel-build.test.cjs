const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Exercise the real entrypoint without invoking external tools or touching
// installed dependencies. A failed prerequisite must prevent app compilation.
const source = fs.readFileSync(path.join(__dirname, 'vercel-build.js'), 'utf8');
test('legacy dashboard shell command delegates to the checked entrypoint', () => {
  const wrapper = fs.readFileSync(
    path.join(__dirname, 'vercel-build.sh'),
    'utf8'
  );
  assert.match(wrapper, /exec node scripts\/vercel-build\.js/);
  assert.doesNotMatch(wrapper, /next build|non-fatal/);
});
function simulate(fail, target = 'preview', overrides = {}) {
  const commands = [];
  const options = [];
  let exitCode;
  const stopped = new Error('build stopped');
  try {
    vm.runInNewContext(source, {
      require(name) {
        assert.equal(name, 'child_process');
        return {
          execSync(command, opts) {
            commands.push(command);
            options.push(opts);
            if (fail?.(command))
              throw Object.assign(new Error('failed'), { status: 7 });
          },
        };
      },
      console: { log() {} },
      process: {
        version: process.version,
        env: {
          NODE_ENV: 'production',
          VERCEL: '1',
          VERCEL_ENV: target,
          PATH: '/usr/bin',
          OPENAI_API_KEY: 'synthetic-deployment-key',
          AUTO_VALIDATION_ENABLED: 'true',
          SUPABASE_SERVICE_ROLE_KEY: 'synthetic-database-key',
          ...overrides,
        },
        exit(code) {
          exitCode = code;
          throw stopped;
        },
      },
    });
  } catch (error) {
    if (error !== stopped) throw error;
  }
  return { commands, options, exitCode };
}

test('QA requires preview, schema verification, staging URLs and two test keys', () => {
  const qa = {
    MINTENANCE_QA_PREVIEW: 'true',
    REQUIRE_SCHEMA_CHECK: 'true',
    NEXT_PUBLIC_APP_URL: 'https://mintenance-native-qa-mintenance.vercel.app/',
    NEXT_PUBLIC_SUPABASE_URL: 'https://pzothyoipifjwnypzcuv.supabase.co',
    STRIPE_SECRET_KEY: 'sk_test_synthetic',
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_synthetic',
  };
  const start = (env, target = 'preview') => simulate(undefined, target, env);
  assert.equal(start(qa).commands.at(-1), 'npx next build');
  const stripe = 'node scripts/readiness/verify-qa-stripe.cjs';
  const preflight = { ...qa, QA_STRIPE_PREFLIGHT: 'true' };
  assert.ok(!start(qa).commands.includes(stripe));
  assert.ok(!start({ QA_STRIPE_PREFLIGHT: 'true' }).commands.includes(stripe));
  assert.ok(start(preflight).commands.includes(stripe));
  assert.ok(
    !start(preflight).commands.some((cmd) =>
      cmd.includes('password-guard-hosted')
    )
  );
  const blocked = simulate((cmd) => cmd === stripe, 'preview', preflight);
  assert.equal(blocked.exitCode, 7);
  assert.ok(!blocked.commands.includes('npx next build'));
  const probe = 'node scripts/readiness/review-staging-payments.cjs';
  const checks = { ...qa, QA_HOSTED_CHECKS: 'true' };
  assert.ok(!start(qa).commands.includes(probe));
  assert.ok(!start({ QA_HOSTED_CHECKS: 'true' }).commands.includes(probe));
  const hosted = start(checks).commands;
  assert.ok(hosted.includes(probe));
  assert.ok(hosted.some((cmd) => cmd.includes('password-guard-hosted.cts')));
  assert.equal(simulate((cmd) => cmd === probe, 'preview', checks).exitCode, 7);
  assert.throws(() => start(qa, 'production'), /QA preview/);
  for (const key of Object.keys(qa).slice(1)) {
    assert.throws(() => start({ ...qa, [key]: undefined }), /QA preview/);
    assert.throws(() => start({ ...qa, [key]: 'invalid' }), /QA preview/);
  }
});

test('unit tests use test mode while Next compilation inherits the deployment environment', () => {
  const { commands, options } = simulate();
  const tests =
    options[commands.findIndex((command) => command.includes('vitest run'))];
  assert.equal(tests.env.NODE_ENV, 'test');
  assert.equal(tests.env.PATH, '/usr/bin');
  assert.deepEqual(Object.keys(tests.env).sort(), ['NODE_ENV', 'PATH']);
  assert.equal(options.at(-1).env, undefined);
});

test('explicit security preparation precedes compilation even with lifecycle scripts disabled', () => {
  const { commands, exitCode } = simulate();
  assert.equal(exitCode, undefined);
  assert.equal(commands[0], 'node scripts/apply-security-patches.cjs');
  assert.equal(commands.at(-1), 'npx next build');
});

for (const [stage, matches] of [
  ['security patch', (s) => s.includes('apply-security-patches')],
  ['missing migration', (s) => s.includes('check-release-migrations')],
  ['shared package', (s) => s.includes('--workspace=packages/types')],
  ['public assets', (s) => s.startsWith('cp ')],
  ['type check', (s) => s === 'npx tsc --noEmit'],
  ['lint', (s) => s.startsWith('npx eslint')],
  ['internal links', (s) => s.includes('check-internal-links')],
  ['web tests', (s) => s.startsWith('npx vitest run')],
]) {
  test(`${stage} failure blocks the application build`, () => {
    const { commands, exitCode } = simulate(matches);
    assert.equal(exitCode, 7);
    assert.equal(commands.includes('npx next build'), false);
    assert.ok(matches(commands.at(-1)));
  });
}

test('production requires hosted Auth verification before building', () => {
  const verify = 'node scripts/ci/verify-hosted-auth.cjs';
  const failed = simulate((cmd) => cmd === verify, 'production');
  assert.equal(failed.exitCode, 7);
  assert.deepEqual(failed.commands, [verify]);
  assert.equal(
    simulate(undefined, 'production').commands.at(-1),
    'npx next build'
  );
  assert.ok(!simulate().commands.includes(verify));
});
