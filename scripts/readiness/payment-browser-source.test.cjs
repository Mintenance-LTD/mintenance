const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash, randomBytes } = require('node:crypto');
const ts = require('typescript');
const { paymentBrowserSource } = require('./payment-browser-source.cjs');

test('only the disposable Next server routes payment writes to the isolated client', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mint-qa-source-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const web = path.join(root, 'apps/web');
  fs.mkdirSync(path.join(root, 'output'));
  const source = path.resolve(__dirname, '../../apps/web');
  for (const file of [
    'tsconfig.json',
    'lib/stripe.ts',
    'lib/stripe/preview.ts',
    'lib/checked-password.ts',
    'test/integration/isolated-stripe.ts',
  ]) {
    fs.mkdirSync(path.dirname(path.join(web, file)), { recursive: true });
    fs.copyFileSync(path.join(source, file), path.join(web, file));
  }
  fs.writeFileSync(path.join(web, '.env.local'), 'synthetic');
  const { directory, cleanup } = paymentBrowserSource(root);
  const resolve = (base, specifier) => {
    const config = ts.readConfigFile(path.join(base, 'tsconfig.json'), ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, base);
    return ts.resolveModuleName(
      specifier, path.join(base, 'app/route.ts'), parsed.options, ts.sys
    ).resolvedModule.resolvedFileName.replaceAll('\\', '/');
  };
  assert.ok(resolve(directory, '@/lib/stripe').endsWith('test/integration/isolated-stripe.ts'));
  assert.ok(resolve(directory, '@/lib/stripe/preview').endsWith('lib/stripe/preview.ts'));
  assert.ok(resolve(web, '@/lib/stripe').endsWith('lib/stripe.ts'));
  assert.equal(fs.existsSync(path.join(directory, '.env.local')), false);
  assert.ok(resolve(directory, '@/lib/checked-password').endsWith('lib/checked-password.ts'));
  assert.equal(fs.existsSync(path.join(directory, 'lib/trial-breach-fixture.cjs')), false);
  cleanup();
  assert.equal(fs.existsSync(directory), false);
  assert.equal(fs.existsSync(path.join(web, 'lib/stripe.ts')), true);

  const trial = paymentBrowserSource(root, { offlineTrial: true });
  t.after(trial.cleanup);
  const copy = resolve(trial.directory, '@/lib/checked-password');
  assert.ok(copy.endsWith('lib/trial-checked-password.ts'));
  assert.ok(resolve(web, '@/lib/checked-password').endsWith('lib/checked-password.ts'));
  const original = fs.readFileSync(path.join(source, 'lib/checked-password.ts'), 'utf8');
  assert.equal(fs.readFileSync(path.join(web, 'lib/checked-password.ts'), 'utf8'), original);
  assert.equal(fs.readFileSync(copy, 'utf8').split('type Target =')[1], original.split('type Target =')[1]);
  assert.ok(fs.existsSync(path.join(trial.directory, 'lib/trial-breach-fixture.cjs')));
});

test('only the single generated trial password receives an offline decision on loopback', async (t) => {
  const { checkPasswordBreach } = require('./trial-breach-fixture.cjs');
  const fresh = () => 'Uk7!' + randomBytes(22).toString('hex').match(/../g).join('-');
  const password = fresh();
  const digest = (value) => createHash('sha256').update(value).digest('hex');
  const env = {
    NODE_ENV: 'development',
    E2E_TESTING: 'true',
    INTEGRATION_TESTS: '1',
    PAYMENT_SANDBOX_TESTS: '1',
    PAYMENT_BROWSER_TESTS: '1',
    TRIAL_CHECKOUT_BROWSER_TESTS: '1',
    NEXT_PUBLIC_APP_URL: 'http://127.0.0.1:3000',
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:57321',
    SUPABASE_TEST_URL: 'http://127.0.0.1:57321',
    STRIPE_SECRET_KEY: 'sk_test_local',
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_local',
    TRIAL_SIGNUP_PASSWORD_DIGEST: digest(password),
  };
  const previous = process.env;
  t.after(() => { process.env = previous; });
  process.env = { ...env };
  const unavailable = { checked: false, isBreached: false };
  assert.deepEqual(await checkPasswordBreach(password), { checked: true, isBreached: false });
  assert.deepEqual(await checkPasswordBreach(fresh()), unavailable);
  for (const key of Object.keys(env)) {
    process.env = { ...env, [key]: '' };
    assert.deepEqual(await checkPasswordBreach(password), unavailable, key);
  }
  for (const override of [
    { NODE_ENV: 'production' },
    { VERCEL_ENV: 'preview' },
    { NEXT_PUBLIC_APP_URL: 'https://example.invalid' },
    { NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', SUPABASE_TEST_URL: 'https://example.invalid' },
    { STRIPE_SECRET_KEY: 'sk_' + 'live_local' },
  ]) {
    process.env = { ...env, ...override };
    assert.deepEqual(await checkPasswordBreach(password), unavailable);
  }
  process.env = { ...env, TRIAL_SIGNUP_PASSWORD_DIGEST: digest('not a signup fixture') };
  assert.deepEqual(await checkPasswordBreach('not a signup fixture'), unavailable);
});
