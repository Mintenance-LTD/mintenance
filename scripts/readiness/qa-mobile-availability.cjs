'use strict';

// Independent of browser QA. The mobile relay only allows approved accounts
// and does not expose /api/version. The browser job verifies the preview SHA.
const { isDeepStrictEqual } = require('node:util');
const { masonryPng } = require('./qa-mobile-availability-wall.cjs');
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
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

function uploadedPhoto(upload, userId) {
  const url = upload?.urls?.[0];
  const prefix =
    origin +
    '/storage/v1/object/sign/assessment-photos/quick-ai/' +
    userId +
    '/';
  if (
    upload?.stored !== 1 ||
    !Array.isArray(upload.skipped) ||
    upload.skipped.length !== 0 ||
    !Array.isArray(upload.urls) ||
    upload.urls.length !== 1 ||
    typeof url !== 'string' ||
    !url.startsWith(prefix) ||
    !/^\d{13}-0\.png\?token=[A-Za-z0-9._-]+$/.test(url.slice(prefix.length))
  )
    throw new QaError('Invalid staging photo upload.');
  return url;
}

function verifiedObservation(result) {
  const evidence = result?.visualEvidence;
  const photo = evidence?.photos?.[0];
  const obs = photo?.observation;
  return (
    typeof result?.assessmentId === 'string' &&
    uuid.test(result.assessmentId) &&
    result.cached !== true &&
    result.protocol === 'observation-only-v1' &&
    result.diagnosisStatus === 'not_established' &&
    evidence?.version === 'visible-evidence-v1' &&
    evidence.diagnosisStatus === 'not_established' &&
    Array.isArray(evidence.photos) &&
    evidence.photos.length === 1 &&
    photo?.photoIndex === 0 &&
    photo.model === 'openai/gpt-4o-mini' &&
    obs?.scope === 'visible_region' &&
    Array.isArray(obs.limitations) &&
    Array.isArray(obs.observations) &&
    obs.observations.every(
      (item) =>
        item?.imageIndex === 0 &&
        typeof item.description === 'string' &&
        item.description.trim()
    ) &&
    obs.crackPresent ===
      obs.observations.some((item) => item.kind === 'crack') &&
    obs.outcome ===
      (obs.observations.length ? 'visible_defect' : 'no_visible_defect')
  );
}

async function verifyMobileAvailability(env, request, log = () => {}) {
  const synthetic = env.QA_SYNTHETIC_PHOTO === 'true';
  const key = env.EXPO_PUBLIC_SUPABASE_ANON_KEY_STAGING;
  const email = env.MOBILE_E2E_HOMEOWNER_EMAIL?.trim();
  const password = env.MOBILE_E2E_HOMEOWNER_PASSWORD;
  if (
    (synthetic &&
      (env.QA_MOBILE_ONLY !== 'true' || env.GITHUB_RUN_ATTEMPT !== '1')) ||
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

  async function send(phase, url, init, allowed = [200], timeout = 30_000) {
    // Surface only the fixed phase. Never print exceptions, response data or identity.
    try {
      if (synthetic) log(phase + ' started');
      const response = await request(url, {
        ...init,
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeout),
      });
      if (synthetic && Number.isInteger(response.status))
        log(phase + ' HTTP ' + response.status);
      if (
        response.redirected ||
        !allowed.includes(response.status) ||
        !response.headers.get('content-type')?.includes('application/json')
      )
        throw new Error();
      return { status: response.status, data: await response.json() };
    } catch {
      throw new QaError('Staging mobile QA failed at ' + phase + '.');
    }
  }

  const read = async (...args) => (await send(...args)).data;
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
    (synthetic && !uuid.test(user.id)) ||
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
  if (!synthetic) return;

  // One first-attempt dispatch, one generated image and no retries, even
  // on timeout. A failure may already have persisted the photo or assessment.
  const body = new FormData();
  body.append(
    'photos',
    new Blob([masonryPng()], { type: 'image/png' }),
    'synthetic-masonry.png'
  );
  const upload = await read(
    'photo upload',
    relay + '/api/assessments/photo-upload',
    { method: 'POST', headers: get.headers, body },
    [201]
  );
  const url = uploadedPhoto(upload, user.id);
  const { status, data } = await send(
    'photo analysis',
    relay + '/api/building-surveyor/assess',
    {
      method: 'POST',
      headers: { ...get.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageUrls: [url],
        domain: 'building',
        analysisConsent: 'quick-photos-v1',
      }),
    },
    [200, 422],
    125_000
  );
  if (status === 422) {
    // The recapture response has no ID. Never look up other assessments.
    if (
      data?.code !== 'INSUFFICIENT_EVIDENCE' ||
      data.outcome !== 'insufficient_evidence' ||
      data.requiresRecapture !== true ||
      data.assessment !== null
    )
      throw new QaError('Invalid photo recapture response.');
    log('Photo recapture requested');
    return;
  }
  if (!verifiedObservation(data))
    throw new QaError('Invalid photo observation.');
  const saved = await read(
    'photo status',
    relay + '/api/assessments/' + data.assessmentId + '/status',
    get
  );
  if (
    saved?.id !== data.assessmentId ||
    saved.isComplete !== true ||
    saved.isFailed !== false ||
    saved.processingStatus !== 'ready' ||
    saved.requiresRecapture !== false ||
    saved.assessment?.damageType !== null ||
    saved.assessment.confidence !== null ||
    !isDeepStrictEqual(saved.assessment.data, data) ||
    !Array.isArray(saved.images) ||
    saved.images.length !== 1 ||
    saved.images[0]?.image_index !== 0 ||
    typeof saved.images[0].image_url !== 'string' ||
    saved.images[0].image_url.split('?')[0] !== url.split('?')[0]
  )
    throw new QaError('Invalid saved photo assessment.');
  log('Photo observation and saved status verified');
}

module.exports = { verifyMobileAvailability };
if (require.main === module) {
  verifyMobileAvailability(process.env, fetch, console.log).catch((error) => {
    console.error(
      error instanceof QaError ? error.message : 'Staging mobile QA failed.'
    );
    process.exitCode = 1;
  });
}
