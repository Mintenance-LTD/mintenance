const fs = require('node:fs');
const pushProfile = 'agency-qa-android-push';

function isAndroidStagingPush(env = process.env) {
  return (
    env.MINTENANCE_ANDROID_STAGING_PROJECT === '1' &&
    env.MINTENANCE_AGENCY_DEVICE_QA === '1' &&
    env.MINTENANCE_STAGING_ANDROID_PUSH === '1' &&
    (!env.EAS_BUILD_PROFILE || env.EAS_BUILD_PROFILE === pushProfile)
  );
}

function isStagingBetaApk(env = process.env) {
  return isAndroidStagingPush(env) && env.MINTENANCE_STAGING_BETA_APK === '1';
}

function stagingAndroidPackage(env = process.env) {
  return isStagingBetaApk(env)
    ? 'com.mintenance.app.staging.beta'
    : 'com.mintenance.app.staging';
}

// Only a dedicated EAS file variable may supply staging's Firebase client.
// A local Expo config evaluation runs before EAS mounts secret files.
function stagingGoogleServicesFile(env = process.env) {
  if (!isAndroidStagingPush(env)) return undefined;
  const file = env.MINTENANCE_STAGING_GOOGLE_SERVICES_JSON;
  if (!file || !fs.existsSync(file)) {
    if (env.EAS_BUILD === 'true' || isStagingBetaApk(env)) {
      throw new Error(
        'Android staging push requires the MINTENANCE_STAGING_GOOGLE_SERVICES_JSON file.'
      );
    }
    return undefined;
  }
  let firebase;
  try {
    firebase = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new Error('Invalid staging Android Firebase configuration.');
  }
  const sender = firebase?.project_info?.project_number;
  const pin = env.MINTENANCE_STAGING_FCM_SENDER_ID;
  const client =
    Array.isArray(firebase?.client) &&
    firebase.client.find(
      (app) =>
        app?.client_info?.android_client_info?.package_name ===
        stagingAndroidPackage(env)
    );
  if (
    typeof sender !== 'string' ||
    !/^\d+$/.test(sender) ||
    (pin && pin !== sender) ||
    !client?.client_info?.mobilesdk_app_id?.startsWith?.(
      '1:' + sender + ':android:'
    ) ||
    !Array.isArray(client.api_key) ||
    !client.api_key.some(
      (key) => typeof key?.current_key === 'string' && key.current_key.trim()
    ) ||
    firebase.private_key ||
    firebase.type === 'service_account'
  ) {
    throw new Error(
      'Staging Firebase configuration does not match the Android staging package and sender.'
    );
  }
  return file;
}

function applyAndroidStagingEnvironment(env = process.env) {
  if (env.MINTENANCE_ANDROID_STAGING_PROJECT !== '1') return;

  // Expo Preview also inherits organisation variables. Select only the
  // dedicated staging inputs before evaluating config or inlining the bundle.
  const supabaseUrl = env.MINTENANCE_STAGING_SUPABASE_URL ?? '';
  const apiUrl = env.MINTENANCE_STAGING_API_URL ?? '';
  Object.assign(env, {
    EXPO_PUBLIC_SUPABASE_URL: supabaseUrl,
    EXPO_PUBLIC_SUPABASE_ANON_KEY:
      env.MINTENANCE_STAGING_SUPABASE_CLIENT_KEY ?? '',
    EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY: env.MINTENANCE_STAGING_STRIPE_KEY ?? '',
    EXPO_PUBLIC_API_URL: apiUrl,
    EXPO_PUBLIC_API_BASE_URL: apiUrl,
    EXPO_PUBLIC_WEB_URL: apiUrl,
    EXPO_PUBLIC_MOBILE_API_GATEWAY_URL: supabaseUrl
      ? `${supabaseUrl}/functions/v1/mobile-api-relay`
      : '',
    EXPO_PUBLIC_ENABLE_ANALYTICS: 'false',
    EXPO_PUBLIC_ENABLE_CRASH_REPORTING: 'false',
    EXPO_PUBLIC_ENABLE_PERFORMANCE_MONITORING: 'false',
    EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS: isAndroidStagingPush(env)
      ? 'true'
      : 'false',
    EXPO_PUBLIC_STAGING_PUSH_FALLBACK: isAndroidStagingPush(env)
      ? 'true'
      : 'false',
    EXPO_PUBLIC_GOOGLE_MAPS_API_KEY: '',
    GOOGLE_MAPS_API_KEY: '',
  });
}

module.exports = {
  applyAndroidStagingEnvironment,
  isStagingBetaApk,
  stagingAndroidPackage,
  isAndroidStagingPush,
  stagingGoogleServicesFile,
};
