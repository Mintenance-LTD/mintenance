const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const yaml = require('js-yaml');
const { verifyRunner, stage, unsignedRelease } = require('./android-beta.cjs');

const root = path.join(__dirname, '../..');
const workflow = yaml.load(
  fs.readFileSync(path.join(root, '.github/workflows/mobile-tests.yml'), 'utf8')
);
const beta = workflow.jobs['standalone-beta-apk'];
const build = beta.steps.find((step) => step.env?.MINTENANCE_STAGING_BETA_APK);
const runner = {
  GITHUB_ACTIONS: 'true',
  RUNNER_ENVIRONMENT: 'github-hosted',
  RUNNER_OS: 'Linux',
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REPOSITORY: 'Mintenance-LTD/mintenance',
  GITHUB_REF: 'refs/heads/qa/readiness-20261224',
  GITHUB_SHA: 'b'.repeat(40),
  BETA_RECIPIENT_AGE:
    'age1l72uc5j7r8feuu5g6wp7k0frjlfpphus0pznzd6uhm9ksffa9q2q7deky8',
};

function isolated(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-beta-'));
  const file = path.join(temp, 'google-services.json');
  t.after(() => {
    fs.rmSync(file, { force: true });
    fs.rmdirSync(temp);
  });
  return {
    ...build.env,
    RUNNER_TEMP: temp,
    MINTENANCE_STAGING_GOOGLE_SERVICES_JSON: file,
    MINTENANCE_STAGING_API_URL:
      'https://mintenance-native-qa-mintenance.vercel.app',
    MINTENANCE_STAGING_SUPABASE_URL: 'https://pzothyoipifjwnypzcuv.supabase.co',
    MINTENANCE_STAGING_SUPABASE_CLIENT_KEY: 'sb_publishable_' + 'a'.repeat(24),
    MINTENANCE_STAGING_STRIPE_KEY: 'pk_test_example',
    MINTENANCE_BETA_GOOGLE_SERVICES_JSON: JSON.stringify({
      project_info: { project_number: '12345' },
      client: [
        {
          client_info: {
            android_client_info: {
              package_name: 'com.mintenance.app.staging.beta',
            },
            mobilesdk_app_id: '1:12345:android:abc',
          },
          api_key: [{ current_key: 'synthetic' }],
        },
      ],
    }),
  };
}

test('standalone dispatch is opt-in, branch-bound and unable to redirect the encrypted output', () => {
  assert.equal(
    workflow.on.workflow_dispatch.inputs.standalone_beta_apk.default,
    false
  );
  assert.match(
    beta.if,
    /github\.event_name == 'workflow_dispatch' && inputs.standalone_beta_apk/
  );
  assert.ok(beta.if.includes(runner.GITHUB_REF));
  assert.deepEqual(beta.permissions, { contents: 'read' });
  assert.equal(beta.steps[0].with['persist-credentials'], false);
  for (const job of Object.values(workflow.jobs)) {
    if (job !== beta) assert.match(job.if, /!inputs\.standalone_beta_apk/);
  }
  verifyRunner(runner);
  for (const field of Object.keys(runner)) {
    assert.throws(() => verifyRunner({ ...runner, [field]: 'other' }));
  }
});

test('native beta uses the pinned tools, no test instrumentation and just one encrypted upload', () => {
  const existing = workflow.jobs['e2e-android'].steps;
  for (const step of beta.steps.filter((step) => step.uses)) {
    const source =
      existing.find((candidate) => candidate.uses === step.uses) ??
      workflow.jobs['unit-tests'].steps.find(
        (candidate) => candidate.uses === step.uses
      );
    assert.ok(source);
    if (source.with?.['java-version'])
      assert.equal(step.with['java-version'], source.with['java-version']);
    if (source.with?.['node-version'])
      assert.equal(step.with['node-version'], source.with['node-version']);
  }
  const commands = beta.steps.map((step) => step.run).join('\n');
  assert.match(commands, /expo prebuild --no-install --platform android/);
  assert.match(commands, /gradlew :app:assembleRelease /);
  assert.doesNotMatch(commands, /detox|AndroidTest|--debug|assembleDebug/i);
  assert.doesNotMatch(
    JSON.stringify(beta),
    /SERVICE_ROLE|MOBILE_E2E_|pk_live_|STRIPE_SECRET/
  );
  const uploads = beta.steps.filter((step) =>
    step.uses?.startsWith('actions/upload-artifact@')
  );
  assert.equal(uploads.length, 1);
  assert.equal(
    uploads[0].with.path,
    '$' + '{{ runner.temp }}/private-android-beta.tar.gz.age'
  );
  assert.equal(uploads[0].with['retention-days'], 1);
  assert.equal(uploads[0].with.name, 'private-android-beta');
  assert.equal(beta.steps.at(-2).run, 'bash scripts/ci/seal-android-beta.sh');
  const sealing = fs.readFileSync(
    path.join(__dirname, 'seal-android-beta.sh'),
    'utf8'
  );
  assert.match(sealing, /--ks-pass file:signing-password\.txt/);
  assert.match(sealing, /apksigner" verify --print-certs/);
  assert.match(sealing, /age --encrypt --recipient "\$BETA_RECIPIENT_AGE"/);
  assert.match(
    sealing,
    /tar -czf - mintenance-beta.apk beta.p12 signing-password.txt metadata.json/
  );
  if (process.platform !== 'win32') {
    execFileSync('bash', ['-n', path.join(__dirname, 'seal-android-beta.sh')]);
  }
});

test('isolated settings feed the real Expo config and enable only staging push', (t) => {
  const env = isolated(t);
  stage(env);
  assert.equal(env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS, 'true');
  assert.equal(env.EXPO_PUBLIC_STAGING_PUSH_FALLBACK, 'true');
  assert.equal(env.EXPO_PUBLIC_ENABLE_CRASH_REPORTING, 'false');
  assert.equal(
    env.EXPO_PUBLIC_MOBILE_API_GATEWAY_URL,
    env.MINTENANCE_STAGING_SUPABASE_URL + '/functions/v1/mobile-api-relay'
  );
  fs.unlinkSync(env.MINTENANCE_STAGING_GOOGLE_SERVICES_JSON);
  execFileSync(
    process.execPath,
    [path.join(__dirname, 'android-beta.cjs'), 'stage'],
    {
      cwd: root,
      env: { ...env, ...runner, PATH: process.env.PATH },
      stdio: 'pipe',
    }
  );
});

test('rejects mixed environments, server credentials, mock data and wrong Firebase clients', (t) => {
  const env = isolated(t);
  for (const [field, value] of Object.entries({
    MINTENANCE_STAGING_BETA_APK: '0',
    MINTENANCE_STAGING_ANDROID_PUSH: '0',
    MINTENANCE_STAGING_SUPABASE_URL: 'https://other.invalid',
    MINTENANCE_STAGING_API_URL: 'https://other.invalid',
    MINTENANCE_STAGING_SUPABASE_CLIENT_KEY: 'sb_secret_forbidden',
    MINTENANCE_STAGING_STRIPE_KEY: 'pk_live_forbidden',
    MINTENANCE_BETA_GOOGLE_SERVICES_JSON: '{"type":"service_account"}',
    EXPO_PUBLIC_USE_MOCK: 'true',
    EXPO_NO_DOTENV: '0',
    EAS_BUILD_PROFILE: 'production',
  })) {
    assert.throws(() => stage({ ...env, [field]: value }));
    assert.equal(
      fs.existsSync(env.MINTENANCE_STAGING_GOOGLE_SERVICES_JSON),
      false
    );
  }
  assert.throws(
    () =>
      stage({
        ...env,
        MINTENANCE_BETA_GOOGLE_SERVICES_JSON:
          env.MINTENANCE_BETA_GOOGLE_SERVICES_JSON.replace(
            '.staging.beta',
            '.staging'
          ),
      }),
    /Firebase/
  );
});

test('only removes the template release debug signer from the intended Expo project', () => {
  const gradle =
    execFileSync(
      process.platform === 'win32' ? 'tar.exe' : 'tar',
      [
        '-xOf',
        path.join(root, 'node_modules/expo/template.tgz'),
        'package/android/app/build.gradle',
      ],
      { encoding: 'utf8' }
    )
      .replaceAll('com.helloworld', 'com.mintenance.app.staging.beta')
      .replace('versionCode 1', 'versionCode 61') +
    "\napply plugin: 'com.google.gms.google-services'\n";
  const unsigned = unsignedRelease(gradle);
  assert.equal(
    unsigned.match(/signingConfig signingConfigs.debug/g)?.length,
    1
  );
  assert.throws(() => unsignedRelease(unsigned));
  assert.throws(() => unsignedRelease(gradle.replaceAll('.staging.beta', '')));
  assert.throws(() =>
    unsignedRelease(gradle.replace('versionCode 61', 'versionCode 60'))
  );
  assert.throws(() =>
    unsignedRelease(gradle + '\ntestInstrumentationRunner "example"')
  );
});
