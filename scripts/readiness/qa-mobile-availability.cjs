'use strict';

// Independent of browser QA. The mobile relay only allows approved accounts
// and does not expose /api/version. The browser job verifies the preview SHA.
const project = 'pzothyoipifjwnypzcuv';
const origin = 'https://' + project + '.supabase.co';
const relay = origin + '/functions/v1/mobile-api-relay';

class QaError extends Error {}

function stagingPublicKey(key) {
  if (/^sb_publishable_[A-Za-z0-9_-]{16,}$/.test(key)) return true;
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(key)) return false;
  try {
    const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url'));
    return claims.role === 'anon' && claims.ref === project;
  } catch {
    return false;
  }
}

async function verifyMobileAvailability(env, request) {
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY_STAGING;
  const email = env.MOBILE_E2E_HOMEOWNER_EMAIL?.trim();
  const password = env.MOBILE_E2E_HOMEOWNER_PASSWORD;
  if (
    env.GITHUB_ACTIONS !== 'true' ||
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    env.GITHUB_REPOSITORY !== 'Mintenance-LTD/mintenance' ||
    env.GITHUB_REF !== 'refs/heads/qa/readiness-20261224' ||
    env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    env.RUNNER_OS !== 'Linux' ||
    !/^[a-f0-9]{40}$/.test(env.QA_EXPECTED_BUILD ?? '') ||
    env.EXPO_PUBLIC_SUPABASE_URL_STAGING?.replace(/\/$/, '') !== origin ||
    !stagingPublicKey(key) ||
    !email ||
    !password
  )
    throw new QaError('Invalid staging mobile QA configuration.');

  async function read(phase, url, init) {
    // Surface only the fixed phase. Never print exceptions, response data or identity.
    try {
      const response = await request(url, {
        ...init,
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(30_000),
      });
      if (
        response.status !== 200 ||
        !response.headers.get('content-type')?.includes('application/json')
      )
        throw new Error();
      return await response.json();
    } catch {
      throw new QaError('Staging mobile QA failed at ' + phase + '.');
    }
  }

  const session = await read(
    'sign-in',
    origin + '/auth/v1/token?grant_type=password',
    {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }
  );
  const user = session?.user;
  // Metadata is a fixture consistency check only. The relay verifies the
  // bearer and beta membership online, and the API enforces account access.
  const roles = [user?.app_metadata?.role, user?.user_metadata?.role].filter(
    (role) => role != null
  );
  if (
    typeof user?.id !== 'string' ||
    !user.id ||
    user.role !== 'authenticated' ||
    !user.email_confirmed_at ||
    typeof user.email !== 'string' ||
    user.email.toLowerCase() !== email.toLowerCase() ||
    !roles.every((role) => role === 'homeowner') ||
    typeof session.access_token !== 'string' ||
    !/^[\w.-]{1,8192}$/.test(session.access_token)
  )
    throw new QaError('Unexpected staging homeowner session.');

  const get = {
    method: 'GET',
    headers: { Authorization: 'Bearer ' + session.access_token },
  };
  // Older accounts may have no app role in Auth metadata. Check the
  // canonical server-owned profile for every session, including new ones.
  const { profile } = await read('profile', relay + '/api/users/profile', get);
  if (profile?.id !== user.id || profile.role !== 'homeowner')
    throw new QaError('Unexpected staging homeowner profile.');
  const features = await read(
    'photo availability',
    relay + '/api/assessments/availability',
    get
  );
  if (
    features?.photoChecksEnabled !== true ||
    features?.walkthroughEnabled !== false
  )
    throw new QaError('Unexpected staging assessment availability.');
  const prefs = await read(
    'notification preferences',
    relay + '/api/user/notification-preferences',
    get
  );
  if (prefs?.user_id !== user.id)
    throw new QaError('Unexpected notification preferences owner.');
  // Session is kept in memory only. Do not sign out other test devices.
}

module.exports = { verifyMobileAvailability };
if (require.main === module) {
  verifyMobileAvailability(process.env, fetch).catch((error) => {
    console.error(
      error instanceof QaError ? error.message : 'Staging mobile QA failed.'
    );
    process.exitCode = 1;
  });
}
