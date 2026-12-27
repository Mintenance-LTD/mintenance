const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');
const {
  resolveBuildEnvironment,
  validateExpoConfig,
} = require('./validate-eas-config.cjs');
const { requiresNativeBuild } = require('./mobile-build-changes.cjs');
const {
  stagingGoogleServicesFile,
} = require('../apps/mobile/staging-build-env.cjs');

test('EAS archive includes shared customer policies but excludes private root documents', () => {
  const ignore = require('ignore')().add(
    fs.readFileSync(path.join(__dirname, '../.easignore'), 'utf8')
  );
  for (const file of ['customer-terms.ts', 'privacy-policy.ts']) {
    assert.equal(ignore.ignores(`packages/shared/src/legal/${file}`), false);
  }
  assert.equal(ignore.ignores('LEGAL/private-agreement.pdf'), true);
  assert.equal(ignore.ignores('output/customer-service-apk.private.json'), true);
  assert.equal(ignore.ignores('apps/mobile/.env.local'), true);
});

const workflow = yaml.load(
  fs.readFileSync(
    path.join(__dirname, '../.github/workflows/ci-cd.yml'),
    'utf8'
  )
);
// Read actual workflow mappings with synthetic secrets, never local credentials.
const secrets = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://ukrjudtlvapiajkjbcrd.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'synthetic-production-client-key',
  EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_live_synthetic',
  EXPO_PUBLIC_SUPABASE_URL_STAGING: 'https://staging-db.example.test',
  EXPO_PUBLIC_SUPABASE_ANON_KEY_STAGING: 'synthetic-staging-client-key',
  EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY_TEST: 'pk_test_synthetic',
  EXPO_PUBLIC_API_URL_STAGING: 'https://staging-api.example.test',
};

function workflowEnvironment(profile, availableSecrets = secrets) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|COMSPEC|PATHEXT|LOCALAPPDATA|APPDATA|USERPROFILE)$/i.test(
        key
      )
    )
  );
  for (const [key, value] of Object.entries(
    workflow.jobs[`build-${profile}`].env
  )) {
    if (key === 'HAS_EXPO') continue;
    const match = value.match(/^\$\{\{ secrets\.(\w+) \}\}$/);
    env[key] = match ? availableSecrets[match[1]] || '' : value;
  }
  return { ...env, CI: '1' };
}

for (const profile of ['production', 'staging']) {
  test(`${profile}: workflow settings resolve real Expo config offline`, () => {
    const env = workflowEnvironment(profile);
    const resolved = resolveBuildEnvironment(profile, env);
    assert.equal(
      resolved.EXPO_PUBLIC_SUPABASE_URL,
      profile === 'production'
        ? secrets.EXPO_PUBLIC_SUPABASE_URL
        : secrets.EXPO_PUBLIC_SUPABASE_URL_STAGING
    );
    assert.equal(
      resolved.EXPO_PUBLIC_API_BASE_URL,
      profile === 'production'
        ? 'https://www.mintenance.co.uk'
        : secrets.EXPO_PUBLIC_API_URL_STAGING
    );
    validateExpoConfig(profile, env);
  });

  for (const setting of [
    'EXPO_PUBLIC_SUPABASE_URL',
    'EXPO_PUBLIC_SUPABASE_ANON_KEY',
    'EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY',
  ]) {
    test(`${profile}: missing ${setting} fails before any Expo invocation`, () => {
      const env = workflowEnvironment(profile);
      env[setting] = '';
      assert.throws(
        () => validateExpoConfig(profile, env),
        new RegExp(`${setting} is required`)
      );
    });
  }

  test(`${profile}: legacy token-only setup reproduces missing release inputs`, () => {
    assert.throws(
      () => resolveBuildEnvironment(profile, {}),
      /Mobile release configuration invalid/
    );
  });

  test(`${profile}: cloud submission remains gated on actual native inputs`, () => {
    const job = workflow.jobs[`build-${profile}`];
    assert.ok(job.needs.includes('quality-checks'));
    assert.ok(job.needs.includes('native-build-changes'));
    assert.match(
      job.if,
      /needs\.native-build-changes\.outputs\.should-build == 'true'/
    );
    const preflight = job.steps.findIndex(
      (step) => step.run === `node scripts/validate-eas-config.cjs ${profile}`
    );
    const submit = job.steps.findIndex((step) =>
      step.run?.startsWith('eas build')
    );
    assert.ok(preflight >= 0 && submit > preflight);
    assert.equal(job.steps[preflight].if, job.steps[submit].if);
    assert.equal(
      requiresNativeBuild([
        'apps/web/e2e/authenticated-contractor-flow.spec.ts',
        '.github/workflows/ci-cd.yml',
      ]),
      false
    );
    assert.equal(requiresNativeBuild(['apps/mobile/app.config.js']), true);
  });
}

test('staging cannot silently fall back to production settings', () => {
  assert.throws(
    () =>
      resolveBuildEnvironment(
        'staging',
        workflowEnvironment('staging', {
          EXPO_PUBLIC_SUPABASE_URL: secrets.EXPO_PUBLIC_SUPABASE_URL,
          EXPO_PUBLIC_SUPABASE_ANON_KEY: secrets.EXPO_PUBLIC_SUPABASE_ANON_KEY,
          EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY:
            secrets.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY,
        })
      ),
    /EXPO_PUBLIC_SUPABASE_URL is required/
  );
  assert.throws(
    () =>
      resolveBuildEnvironment('staging', {
        ...workflowEnvironment('staging'),
        EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_live_synthetic',
      }),
    /Staging builds require a sandbox EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY/
  );
});

test('private credentials and missing staging API settings stay rejected without values in errors', () => {
  const secret = 'sk_test_SYNTHETIC_NOT_A_REAL_KEY';
  assert.throws(
    () =>
      resolveBuildEnvironment('production', {
        ...workflowEnvironment('production'),
        EXPO_PUBLIC_SUPABASE_ANON_KEY: secret,
      }),
    (error) =>
      error.message.includes('Private credentials') &&
      !error.message.includes(secret)
  );
  assert.throws(
    () =>
      resolveBuildEnvironment('staging', {
        ...workflowEnvironment('staging'),
        EXPO_PUBLIC_API_BASE_URL: '',
        EXPO_PUBLIC_API_URL: '',
      }),
    /EXPO_PUBLIC_API_BASE_URL is required/
  );
});

test('isolated beta APK resolves the verified relay with OTA disabled and existing package identity', () => {
  const env = {
    ...workflowEnvironment('production'),
    EXPO_PUBLIC_SUPABASE_URL: 'https://ukrjudtlvapiajkjbcrd.supabase.co',
  };
  const resolved = resolveBuildEnvironment('beta-login-test', env);
  const config = validateExpoConfig('beta-login-test', env);
  assert.equal(
    resolved.EXPO_PUBLIC_MOBILE_API_GATEWAY_URL,
    'https://ukrjudtlvapiajkjbcrd.supabase.co/functions/v1/mobile-api-relay'
  );
  assert.equal(resolved.EXPO_PUBLIC_USE_MOCK, 'false');
  assert.equal(resolved.NODE_ENV, 'production');
  assert.equal(config.android.package, 'com.mintenance.app');
  assert.equal(config.android.versionCode, 47);
  assert.equal(config.name, 'Mintenance Beta');
  assert.equal(config.runtimeVersion, '1.2.4-beta-login1');
  assert.equal(config.updates.enabled, false);
  assert.deepEqual(
    config.plugins.find((plugin) => plugin[0] === 'expo-sqlite'),
    ['expo-sqlite', { useSQLCipher: true }]
  );
  const profiles = require('../apps/mobile/eas.json').build;
  assert.equal(profiles['beta-login-test'].extends, 'preview');
  assert.equal(profiles['beta-login-test'].channel, 'beta-login-test');
  assert.equal(profiles['beta-login-test'].credentialsSource, 'remote');
  assert.equal(profiles.preview.distribution, 'internal');
  assert.equal(profiles.preview.android.buildType, 'apk');
  assert.equal(profiles.preview.environment, 'production');
});

test('ordinary production config retains its runtime, version and update behavior', () => {
  const config = validateExpoConfig(
    'production',
    workflowEnvironment('production')
  );
  assert.equal(config.android.versionCode, 67);
  assert.deepEqual(Object.entries(require('../apps/mobile/eas.json').build).filter(([,entry])=>entry.distribution==='store').map(([name])=>name),['production']);
  assert.equal(config.name, 'Mintenance');
  assert.equal(config.runtimeVersion, '1.2.4-sqlcipher1');
  assert.notEqual(config.updates.enabled, false);
});

test('internal APK upgrades existing test builds and always runs its embedded bundle', () => {
  const config = validateExpoConfig('internal', {
    ...workflowEnvironment('production'),
    EXPO_PUBLIC_SUPABASE_URL: 'https://ukrjudtlvapiajkjbcrd.supabase.co',
  });
  const internal = require('../apps/mobile/eas.json').build.internal;
  assert.equal(internal.distribution, 'internal');
  assert.equal(internal.android.buildType, 'apk');
  assert.equal(internal.android.gradleCommand, ':app:assembleRelease');
  assert.equal(internal.credentialsSource, 'remote');
  assert.equal(config.android.package, 'com.mintenance.app');
  assert.equal(config.android.versionCode, 66);
  assert.equal(config.name, 'Mintenance Internal');
  assert.equal(config.runtimeVersion, '1.2.4-internal50');
  assert.equal(config.updates.enabled, false);
});

test('internal Android worker requires a matching Firebase messaging app', (t) => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'mintenance-fcm-'));
  const file = path.join(dir, 'google-services.json');
  t.after(() => {
    fs.unlinkSync(file);
    fs.rmdirSync(dir);
  });
  const env = {
    ...workflowEnvironment('production'),
    EXPO_PUBLIC_SUPABASE_URL: 'https://ukrjudtlvapiajkjbcrd.supabase.co',
    EAS_BUILD: 'true',
    EAS_BUILD_PLATFORM: 'android',
    GOOGLE_SERVICES_JSON: file,
  };
  const fixture = (package_name) => JSON.stringify({
    project_info: { project_number: '1234' },
    client: [{ client_info: { mobilesdk_app_id: '1:1234:android:fixture', android_client_info: { package_name } } }],
  });
  fs.writeFileSync(file, fixture('com.example.unrelated'));
  assert.throws(() => validateExpoConfig('internal', env), /Expo config evaluation failed/);
  fs.writeFileSync(file, fixture('com.mintenance.app'));
  assert.throws(()=>validateExpoConfig('production',{...env,MINTENANCE_FCM_SENDER_ID:'other'}),/Expo config evaluation failed/);
  assert.equal(validateExpoConfig('production',env).android.googleServicesFile,file);
  const config = validateExpoConfig('internal', env);
  assert.equal(config.android.googleServicesFile, file);
  assert.ok(config.plugins.some((p) => p[0] === 'expo-notifications'));
});

test('internal APK rejects an unreviewed backend', () => {
  assert.throws(
    () => validateExpoConfig('internal', {...workflowEnvironment('production'), EXPO_PUBLIC_SUPABASE_URL:'https://other.example.test'}),
    /Expo config evaluation failed/
  );
});

test('iOS simulator embeds the same reviewed release bundle without device signing', () => {
  const config = validateExpoConfig('ios-simulator', {
    ...workflowEnvironment('production'),
    EXPO_PUBLIC_SUPABASE_URL: 'https://ukrjudtlvapiajkjbcrd.supabase.co',
  });
  const profile = require('../apps/mobile/eas.json').build['ios-simulator'];
  assert.equal(profile.extends, 'internal');
  assert.equal(profile.ios.simulator, true);
  assert.equal(profile.ios.buildConfiguration, 'Release');
  assert.equal(config.ios.bundleIdentifier, 'com.mintenance.app');
  assert.equal(config.runtimeVersion, '1.2.4-internal50');
  assert.equal(config.updates.enabled, false);
});

test('native build workflow defaults to a manually requested internal APK', () => {
  const native = yaml.load(fs.readFileSync(path.join(__dirname, '../.github/workflows/mobile-build.yml'), 'utf8'));
  assert.equal(native.on.workflow_dispatch.inputs.profile.default, 'internal');
  assert.ok(native.on.workflow_dispatch.inputs.profile.options.includes('internal'));
  for (const name of ['build-android', 'build-ios']) {
    assert.match(native.jobs[name].if, /github\.event_name == 'workflow_dispatch'/);
  }
  assert.match(workflow.jobs['build-production'].if, /vars\.ENABLE_AUTOMATIC_STORE_BUILDS == 'true'/);
});

test('beta APK rejects a different Supabase project before a build is submitted', () => {
  assert.throws(
    () =>
      validateExpoConfig('beta-login-test', {...workflowEnvironment('production'), EXPO_PUBLIC_SUPABASE_URL:'https://other.example.test'}),
    /Expo config evaluation failed/
  );
});

test('beta APK still requires public client settings and rejects private keys without logging values', () => {
  const env = {
    ...workflowEnvironment('production'),
    EXPO_PUBLIC_SUPABASE_URL: 'https://ukrjudtlvapiajkjbcrd.supabase.co',
  };
  assert.throws(
    () =>
      resolveBuildEnvironment('beta-login-test', {
        ...env,
        EXPO_PUBLIC_SUPABASE_ANON_KEY: '',
      }),
    /EXPO_PUBLIC_SUPABASE_ANON_KEY is required/
  );
  const secret = 'sb_secret_SYNTHETIC_NOT_A_REAL_KEY';
  assert.throws(
    () =>
      resolveBuildEnvironment('beta-login-test', {
        ...env,
        EXPO_PUBLIC_SUPABASE_ANON_KEY: secret,
      }),
    (error) =>
      error.message.includes('Private credentials') &&
      !error.message.includes(secret)
  );
});

test('isolated Android QA preflights the staged APK and fails without client configuration', () => {
  const env = {
    ...workflowEnvironment('production'),
    MINTENANCE_STAGING_SUPABASE_URL: 'https://pzothyoipifjwnypzcuv.supabase.co',
    MINTENANCE_STAGING_API_URL: 'https://mintenance-native-qa-mintenance.vercel.app',
    MINTENANCE_STAGING_SUPABASE_CLIENT_KEY: 'synthetic-staging-client-key',
    MINTENANCE_STAGING_STRIPE_KEY: 'pk_test_synthetic',
  };
  const profile = 'agency-qa-android';
  const resolved = resolveBuildEnvironment(profile, env);
  assert.equal(resolved.EXPO_PUBLIC_SUPABASE_URL, 'https://pzothyoipifjwnypzcuv.supabase.co');
  assert.equal(resolved.EXPO_PUBLIC_API_BASE_URL, 'https://mintenance-native-qa-mintenance.vercel.app');
  assert.equal(resolved.EXPO_PUBLIC_SUPABASE_ANON_KEY, env.MINTENANCE_STAGING_SUPABASE_CLIENT_KEY);
  assert.equal(resolved.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY, env.MINTENANCE_STAGING_STRIPE_KEY);
  const config = validateExpoConfig(profile, env);
  assert.equal(config.slug, 'mintenance-android-staging');
  assert.equal(config.extra.eas.projectId, '65a2e789-0cf7-4dad-b435-fc128a8e4cdc');
  assert.equal(config.android.package, 'com.mintenance.app.staging');
  assert.deepEqual(config.android.intentFilters, []);
  assert.equal(config.updates.enabled, false);
  assert.equal(config.android.googleServicesFile, undefined);
  assert.equal(resolved.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS, 'false');
  assert.throws(
    () => validateExpoConfig(profile, { ...env, MINTENANCE_STAGING_SUPABASE_URL: 'https://production.example.test' }),
    /EXPO_PUBLIC_SUPABASE_URL must match isolated Agency QA settings/
  );
  assert.throws(() => validateExpoConfig(profile, { ...env, MINTENANCE_STAGING_SUPABASE_CLIENT_KEY: '' }), /EXPO_PUBLIC_SUPABASE_ANON_KEY is required/);
  assert.throws(() => validateExpoConfig(profile, { ...env, MINTENANCE_STAGING_STRIPE_KEY: 'pk_live_synthetic' }), /sandbox/);
});

test('staging push preflight isolates the Android project and cloud-only Firebase file', () => {
  const profile = 'agency-qa-android-push';
  const env = {
    ...workflowEnvironment('production'),
    MINTENANCE_STAGING_SUPABASE_URL: 'https://pzothyoipifjwnypzcuv.supabase.co',
    MINTENANCE_STAGING_API_URL: 'https://mintenance-native-qa-mintenance.vercel.app',
    MINTENANCE_STAGING_SUPABASE_CLIENT_KEY: 'synthetic-staging-client-key',
    MINTENANCE_STAGING_STRIPE_KEY: 'pk_test_synthetic',
    GOOGLE_SERVICES_JSON: __filename,
    GOOGLE_SERVICES_PLIST: __filename,
  };
  const resolved = resolveBuildEnvironment(profile, env);
  assert.equal(resolved.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS, 'true');
  assert.equal(resolved.EXPO_PUBLIC_STAGING_PUSH_FALLBACK, 'true');
  assert.equal(resolved.EXPO_PUBLIC_ENVIRONMENT, 'staging');
  assert.equal(resolved.EXPO_PUBLIC_SUPABASE_ANON_KEY, env.MINTENANCE_STAGING_SUPABASE_CLIENT_KEY);
  assert.equal(resolved.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY, env.MINTENANCE_STAGING_STRIPE_KEY);
  const local = validateExpoConfig(profile, env);
  assert.equal(local.android.googleServicesFile, undefined);
  assert.equal(local.ios.googleServicesFile, undefined);
  assert.equal(local.android.versionCode, 61);
  assert.equal(local.android.package, 'com.mintenance.app.staging');
  assert.equal(local.extra.eas.projectId, '65a2e789-0cf7-4dad-b435-fc128a8e4cdc');
  assert.equal(local.updates.enabled, false);
  assert.deepEqual(local.android.intentFilters, []);
  const worker = { ...resolved, EAS_BUILD: 'true', EAS_BUILD_PLATFORM: 'android' };
  assert.throws(() => stagingGoogleServicesFile(worker), /MINTENANCE_STAGING_GOOGLE_SERVICES_JSON/);
  assert.throws(() => resolveBuildEnvironment(profile, {...env, EAS_BUILD_PLATFORM: 'ios'}), /isolated Android/);
  assert.throws(() => resolveBuildEnvironment(profile, {...env, MINTENANCE_STAGING_API_URL: 'https://www.mintenance.co.uk'}), /isolated Agency QA/);
  assert.throws(() => resolveBuildEnvironment(profile, {...env, MINTENANCE_STAGING_STRIPE_KEY: 'pk_live_synthetic'}), /sandbox/);

  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'qa-firebase-test-'));
  const file = path.join(dir, 'synthetic-firebase.json');
  const withFile = { ...worker, MINTENANCE_STAGING_GOOGLE_SERVICES_JSON: file };
  const synthetic = {
    project_info: { project_number: '12345', project_id: 'synthetic-project' },
    client: [{
      client_info: { mobilesdk_app_id: '1:12345:android:abc', android_client_info: { package_name: 'com.mintenance.app.staging' } },
      api_key: [{ current_key: 'synthetic-client' }],
    }],
  };
  try {
    fs.writeFileSync(file, JSON.stringify(synthetic));
    assert.equal(stagingGoogleServicesFile(withFile), file);
    assert.equal(validateExpoConfig(profile, withFile).android.googleServicesFile, file);
    const beta = { ...withFile, MINTENANCE_STAGING_BETA_APK: '1', EAS_BUILD: 'false' };
    assert.throws(() => stagingGoogleServicesFile(beta), /package and sender/);
    assert.throws(() => stagingGoogleServicesFile({ ...beta, MINTENANCE_STAGING_GOOGLE_SERVICES_JSON: '' }), /MINTENANCE_STAGING_GOOGLE_SERVICES_JSON/);
    assert.throws(() => resolveBuildEnvironment('agency-qa-android', beta), /beta APK/);
    synthetic.client[0].client_info.android_client_info.package_name = 'com.mintenance.app.staging.beta';
    fs.writeFileSync(file, JSON.stringify(synthetic));
    const apk = validateExpoConfig(profile, beta);
    assert.equal(apk.android.package, 'com.mintenance.app.staging.beta');
    assert.equal(apk.name, 'Mintenance Beta QA');
    assert.equal(apk.android.versionCode, 61);
    assert.equal(apk.scheme, 'mintenance-staging-beta');
    assert.equal(apk.extra.eas.projectId, local.extra.eas.projectId);
    assert.equal(apk.updates.enabled, false);
    assert.deepEqual(apk.android.intentFilters, []);
    assert.throws(() => stagingGoogleServicesFile(withFile), /package and sender/);
    synthetic.client[0].client_info.android_client_info.package_name = 'com.mintenance.app.staging';
    fs.writeFileSync(file, JSON.stringify(synthetic));
    assert.equal(stagingGoogleServicesFile(resolveBuildEnvironment('agency-qa-android', withFile)), undefined);
    assert.throws(() => stagingGoogleServicesFile({...withFile, MINTENANCE_STAGING_FCM_SENDER_ID: '67890'}), /package and sender/);
    fs.writeFileSync(file, JSON.stringify({...synthetic, private_key:'synthetic-secret'}));
    assert.throws(() => stagingGoogleServicesFile(withFile), error => !error.message.includes('synthetic-secret'));
    synthetic.client[0].client_info.android_client_info.package_name = 'com.mintenance.app';
    fs.writeFileSync(file, JSON.stringify(synthetic));
    assert.throws(() => stagingGoogleServicesFile(withFile), /package and sender/);
    fs.writeFileSync(file, 'invalid synthetic-private-content');
    assert.throws(() => stagingGoogleServicesFile(withFile), error => !error.message.includes('synthetic-private-content'));
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
});
