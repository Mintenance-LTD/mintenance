// GitHub-hosted private beta only. No account credentials or server keys.
const fs = require('node:fs');
const path = require('node:path');
const {
  applyAndroidStagingEnvironment,
  isStagingBetaApk,
  stagingGoogleServicesFile,
} = require('../../apps/mobile/staging-build-env.cjs');
const {
  validateReleaseEnvironment,
} = require('../../apps/mobile/validate-release-env.js');
const {
  validatePublicBuildEnvironment,
} = require('../../apps/mobile/validate-public-build-env.js');

// A dispatch input alone must never choose who receives a signing identity.
const recipient =
  'age1l72uc5j7r8feuu5g6wp7k0frjlfpphus0pznzd6uhm9ksffa9q2q7deky8';

function verifyRunner(env) {
  if (
    env.GITHUB_ACTIONS !== 'true' ||
    env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    env.RUNNER_OS !== 'Linux' ||
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    env.GITHUB_REPOSITORY !== 'Mintenance-LTD/mintenance' ||
    env.GITHUB_REF !== 'refs/heads/qa/readiness-20261224' ||
    !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA ?? '') ||
    env.BETA_RECIPIENT_AGE !== recipient
  ) {
    throw new Error('Expected the QA runner and reviewed public recipient.');
  }
}

function stage(env) {
  if (
    !isStagingBetaApk(env) ||
    env.EAS_BUILD_PROFILE !== 'agency-qa-android-push' ||
    env.EAS_BUILD_PLATFORM !== 'android' ||
    env.EXPO_NO_DOTENV !== '1' ||
    env.NODE_ENV !== 'production' ||
    env.SENTRY_DISABLE_AUTO_UPLOAD !== 'true'
  ) {
    throw new Error('Expected the isolated Android push beta profile.');
  }
  applyAndroidStagingEnvironment(env);
  validatePublicBuildEnvironment(env);
  validateReleaseEnvironment(env);
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key)) {
    let claims;
    try {
      const parts = key.split('.');
      if (parts.length === 3) {
        claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
      }
    } catch {
      // Parsing errors must never include a credential in the build output.
    }
    if (claims?.role !== 'anon' || claims.ref !== 'pzothyoipifjwnypzcuv') {
      throw new Error('Expected a staging Supabase public client key.');
    }
  }

  const file = path.join(env.RUNNER_TEMP, 'google-services.json');
  const raw = env.MINTENANCE_BETA_GOOGLE_SERVICES_JSON;
  if (
    env.MINTENANCE_STAGING_GOOGLE_SERVICES_JSON !== file ||
    !raw ||
    /private_key|client_secret|service_account|refresh_token|BEGIN .*PRIVATE KEY/i.test(
      raw
    )
  ) {
    throw new Error('Expected only the staging Firebase Android client file.');
  }
  fs.writeFileSync(file, raw, { mode: 0o600, flag: 'wx' });
  stagingGoogleServicesFile(env);
}

function unsignedRelease(gradle) {
  const identity =
    /^(?:\s*)(?:namespace|applicationId)\s+["']com\.mintenance\.app\.staging\.beta["']\s*$/gm;
  const releaseSigning =
    /(\brelease\s*\{[^{}]*?)\bsigningConfig\s+signingConfigs\.debug\b/;
  if (
    gradle.match(identity)?.length !== 2 ||
    !/^\s*versionCode\s+61\s*$/m.test(gradle) ||
    !gradle.includes('com.google.gms.google-services') ||
    /testInstrumentationRunner|com\.wix:detox/i.test(gradle) ||
    !releaseSigning.test(gradle)
  ) {
    throw new Error('Unexpected Android project or release signing setup.');
  }
  // The Expo template signs release builds with debug.keystore by default.
  // Produce an unsigned APK so Gradle/Metro never see the private beta key.
  return gradle.replace(releaseSigning, '$1');
}

function main(command, env) {
  verifyRunner(env);
  if (command === 'preflight') return;
  if (command === 'stage') {
    stage(env);
    const { expo } = require('../../apps/mobile/app.config.js');
    if (
      expo.android.package !== 'com.mintenance.app.staging.beta' ||
      expo.android.versionCode !== 61 ||
      expo.android.googleServicesFile !==
        env.MINTENANCE_STAGING_GOOGLE_SERVICES_JSON ||
      expo.scheme !== 'mintenance-staging-beta' ||
      expo.updates.enabled !== false
    ) {
      throw new Error('Unexpected Expo beta identity or update policy.');
    }
    return;
  }
  if (command !== 'unsigned') throw new Error('Unknown Android build command.');
  const app = path.join(__dirname, '../../apps/mobile/android/app');
  const gradle = path.join(app, 'build.gradle');
  const firebase = path.join(app, 'google-services.json');
  if (
    !fs
      .readFileSync(firebase)
      .equals(fs.readFileSync(stagingGoogleServicesFile(env)))
  ) {
    throw new Error('Expo did not copy the staging Firebase client.');
  }
  fs.writeFileSync(gradle, unsignedRelease(fs.readFileSync(gradle, 'utf8')));
}

module.exports = { verifyRunner, stage, unsignedRelease };
if (require.main === module) main(process.argv[2], process.env);
