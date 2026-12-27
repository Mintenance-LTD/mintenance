// Run after EAS resolves public settings and before Expo bundles the app.
function validateReleaseEnvironment(env = process.env) {
  const staging =
    env.EAS_BUILD_PROFILE === 'staging' ||
    env.EXPO_PUBLIC_ENVIRONMENT === 'staging';
  const release =
    env.MINTENANCE_STAGING_BETA_APK === '1' ||
    env.NODE_ENV === 'production' ||
    env.MINTENANCE_AGENCY_DEVICE_QA === '1' ||
    staging ||
    env.EXPO_PUBLIC_ENVIRONMENT === 'production' ||
    (env.EAS_BUILD_PROFILE && env.EAS_BUILD_PROFILE !== 'development');
  if (!release) return;

  const errors = [];
  if (env.MINTENANCE_STAGING_BETA_APK === '1' && (
    env.EAS_BUILD_PROFILE !== 'agency-qa-android-push' ||
    env.EAS_BUILD_PLATFORM !== 'android'
  )) errors.push('The beta APK requires the isolated Android push profile');
  const stagingPush = env.EAS_BUILD_PROFILE === 'agency-qa-android-push' ||
    env.MINTENANCE_STAGING_ANDROID_PUSH === '1';
  if (stagingPush && (
    env.MINTENANCE_ANDROID_STAGING_PROJECT !== '1' ||
    env.MINTENANCE_AGENCY_DEVICE_QA !== '1' ||
    env.MINTENANCE_STAGING_ANDROID_PUSH !== '1' ||
    env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS !== 'true' ||
    env.EXPO_PUBLIC_STAGING_PUSH_FALLBACK !== 'true' ||
    (env.EAS_BUILD_PLATFORM && env.EAS_BUILD_PLATFORM !== 'android') ||
    (env.EAS_BUILD_PROFILE && env.EAS_BUILD_PROFILE !== 'agency-qa-android-push')
  )) errors.push('Staging push requires the isolated Android push profile');
  const store =
    env.EAS_BUILD_PROFILE === 'production' ||
    (!env.EAS_BUILD_PROFILE && env.EXPO_PUBLIC_ENVIRONMENT === 'production');
  if (env.EAS_BUILD_PROFILE === 'production-store')
    errors.push('The retired profile is invalid. Select production.');
  if (store) {
    const auth = 'https://ukrjudtlvapiajkjbcrd.supabase.co';
    const api = 'https://www.mintenance.co.uk';
    if (env.EXPO_PUBLIC_ENVIRONMENT !== 'production')
      errors.push(
        'EXPO_PUBLIC_ENVIRONMENT must be production for store builds'
      );
    for (const [name, expected] of Object.entries({
      EXPO_PUBLIC_API_BASE_URL: api,
      EXPO_PUBLIC_API_URL: api,
      EXPO_PUBLIC_WEB_URL: api,
      EXPO_PUBLIC_SUPABASE_URL: auth,
      EXPO_PUBLIC_MOBILE_API_GATEWAY_URL:
        auth + '/functions/v1/mobile-api-relay',
    })) {
      if (env[name] && env[name].replace(/\/$/, '') !== expected)
        errors.push(name + ' must match the reviewed production origin');
    }
    if (!env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith('pk_live_'))
      errors.push(
        'Store builds require a live EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY'
      );
    for (const name of [
      'MINTENANCE_BETA_LOGIN_BUILD',
      'MINTENANCE_INTERNAL_BUILD',
      'MINTENANCE_AGENCY_DEVICE_QA',
      'MINTENANCE_ANDROID_STAGING_PROJECT',
    ]) {
      if (env[name] === '1')
        errors.push(name + ' cannot be enabled for store builds');
    }
  }
  for (const name of [
    'EXPO_PUBLIC_SUPABASE_URL',
    'EXPO_PUBLIC_SUPABASE_ANON_KEY',
    'EXPO_PUBLIC_API_BASE_URL',
    'EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY',
  ]) {
    if (!env[name]?.trim()) errors.push(`${name} is required`);
  }
  for (const [name, value] of Object.entries(env)) {
    if (
      (name.startsWith('EXPO_PUBLIC_') || name === 'GOOGLE_MAPS_API_KEY') &&
      /\$\{[^}]+\}/.test(value || '')
    )
      errors.push(`${name} contains an unresolved placeholder`);
  }
  for (const name of [
    'EXPO_PUBLIC_SUPABASE_URL',
    'EXPO_PUBLIC_API_BASE_URL',
    'EXPO_PUBLIC_API_URL',
    'EXPO_PUBLIC_WEB_URL',
    'EXPO_PUBLIC_MOBILE_API_GATEWAY_URL',
  ]) {
    if (!env[name]) continue;
    try {
      const url = new URL(env[name]);
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      )
        throw new Error();
      if (
        staging &&
        [
          'mintenance.co.uk',
          'www.mintenance.co.uk',
          'ukrjudtlvapiajkjbcrd.supabase.co',
        ].includes(url.hostname.replace(/\.$/, ''))
      ) {
        errors.push(`${name} points to production. Use the staging backend.`);
      }
    } catch {
      errors.push(`${name} must be a public HTTPS URL`);
    }
  }
  if (
    env.EXPO_PUBLIC_API_URL &&
    env.EXPO_PUBLIC_API_BASE_URL &&
    env.EXPO_PUBLIC_API_URL.replace(/\/$/, '') !==
      env.EXPO_PUBLIC_API_BASE_URL.replace(/\/$/, '')
  ) {
    errors.push('API URL settings must point to the same backend');
  }
  const key = env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  if (key && !/^pk_(test|live)_[A-Za-z0-9]+$/.test(key))
    errors.push('Stripe publishable key is malformed');
  if (staging && key && !key.startsWith('pk_test_')) {
    errors.push(
      'Staging builds require a sandbox EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY'
    );
  }
  if (env.EXPO_PUBLIC_USE_MOCK === 'true')
    errors.push('Release builds cannot use mock data');
  if (
    env.MINTENANCE_AGENCY_DEVICE_QA === '1' ||
    ['agency-qa-android', 'agency-qa-android-push', 'agency-qa-ios-simulator'].includes(
      env.EAS_BUILD_PROFILE
    )
  ) {
    const stage = 'https://mintenance-native-qa-mintenance.vercel.app';
    const auth = 'https://pzothyoipifjwnypzcuv.supabase.co';
    const required = {
      MINTENANCE_AGENCY_DEVICE_QA: '1',
      EXPO_PUBLIC_ENVIRONMENT: 'staging',
      EXPO_PUBLIC_SUPABASE_URL: auth,
      EXPO_PUBLIC_MOBILE_API_GATEWAY_URL: `${auth}/functions/v1/mobile-api-relay`,
      EXPO_PUBLIC_API_URL: stage,
      EXPO_PUBLIC_API_BASE_URL: stage,
      EXPO_PUBLIC_WEB_URL: stage,
      EXPO_PUBLIC_USE_MOCK: 'false',
      EXPO_PUBLIC_ENABLE_CRASH_REPORTING: 'false',
    };
    for (const [name, expected] of Object.entries(required)) {
      if (env[name] !== expected)
        errors.push(`${name} must match isolated Agency QA settings`);
    }
    if (
      env.MINTENANCE_INTERNAL_BUILD === '1' ||
      env.MINTENANCE_BETA_LOGIN_BUILD === '1'
    ) {
      errors.push(
        'Agency QA cannot use internal or beta production configuration'
      );
    }
  }
  // Never include setting values in build logs.
  if (errors.length)
    throw new Error(
      `Mobile release configuration invalid: ${errors.join('; ')}`
    );
}

module.exports = { validateReleaseEnvironment };
