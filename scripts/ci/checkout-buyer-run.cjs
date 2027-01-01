// One-time, explicitly invited QA signups. No credentials leave the hosted job.
const { randomBytes } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const { runCard } = require('./checkout-buyer-card.cjs');
const env = process.env;
const ios = process.platform === 'darwin';
const origin = 'https://pzothyoipifjwnypzcuv.supabase.co';
const relay = '/functions/v1/mobile-api-relay/api/';
const apikey = env.STAGING_CLIENT_KEY;
delete env.STAGING_CLIENT_KEY;
const callback =
  'https://mintenance-native-qa-mintenance.vercel.app/auth/callback';
const deadline = Date.parse('2027-01-01T22:15:00Z');
class Stop extends Error {}
function check(ok, label) {
  if (!ok) throw new Stop(label);
}
function guard() {
  check(
    env.GITHUB_ACTIONS === 'true' &&
      env.GITHUB_REPOSITORY === 'Mintenance-LTD/mintenance' &&
      env.GITHUB_EVENT_NAME === 'push' &&
      env.GITHUB_RUN_ATTEMPT === '1' &&
      env.RUNNER_ENVIRONMENT === 'github-hosted' &&
      env.GITHUB_REF === 'refs/heads/qa/trial-20270101' &&
      /^[0-9]{10,14}$/.test(env.GITHUB_RUN_ID) &&
      Date.now() < deadline &&
      env.APP_ID ===
        (ios ? 'com.mintenance.app' : 'com.mintenance.app.staging') &&
      env.BUILD_ID ===
        (ios
          ? '57a83d82-9a90-418f-9d0e-a716217fddd4'
          : '8140ea18-88e5-4eb7-951c-37198ea428fc') &&
      (ios ? !!env.QA_DEVICE : process.platform === 'linux'),
    'outside-authorized-run'
  );
  check(apikey, 'missing-staging-client');
  if (!apikey.startsWith('sb_publishable_')) {
    const claims = JSON.parse(Buffer.from(apikey.split('.')[1], 'base64url'));
    check(
      claims.role === 'anon' && claims.ref === 'pzothyoipifjwnypzcuv',
      'wrong-staging-client'
    );
  }
}
async function call(path, body, token) {
  const headers = { 'content-type': 'application/json', apikey };
  if (token) headers.authorization = 'Bearer ' + token;
  else if (apikey.startsWith('eyJ')) headers.authorization = 'Bearer ' + apikey;
  const response = await fetch(origin + path, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(33000),
  });
  return {
    code: response.status,
    json: await response.json().catch(() => ({})),
  };
}
async function register(email, password) {
  const { code, json: r } = await call(relay + 'auth/check-password-breach', {
    password,
    signupEmail: email,
  });
  check(
    code === 200 &&
      r.checked === true &&
      r.isBreached === false &&
      r.authUrl === origin &&
      ((r.mode === 'compatibility' && r.ticket === undefined) ||
        (r.mode === undefined && /^Mw1![a-f0-9]{64}$/.test(r.ticket))),
    'password-check-' + code
  );
  const last = ios ? 'Apple' : 'Android';
  const signed = await call(
    '/auth/v1/signup?redirect_to=' + encodeURIComponent(callback),
    {
      email,
      password: r.ticket ?? password,
      security_meta: {},
      data: {
        first_name: 'Test',
        last_name: last,
        full_name: 'Test ' + last,
        role: 'homeowner',
        phone: ios ? '+447700900668' : '+447700900669',
        terms_version: '2026-11-03',
        terms_accepted: true,
      },
    }
  );
  const account = signed.json.user ?? signed.json;
  check(
    signed.code === 200 &&
      account.id &&
      account.email === email &&
      !signed.json.access_token &&
      !account.email_confirmed_at &&
      account.identities?.length === 1,
    'new-signup-' + signed.code
  );
  console.log('staging-signup-awaiting-confirmation');
  for (let tries = 0; tries < 9; tries++) {
    await sleep(tries ? 85000 : 65000);
    const login = await call('/auth/v1/token?grant_type=password', {
      email,
      password,
    });
    if (login.json.error_code === 'email_not_confirmed') continue;
    const { user, access_token } = login.json;
    check(
      login.code === 200 &&
        user?.id === account.id &&
        user.email === email &&
        user.email_confirmed_at &&
        access_token,
      'confirmed-account-signin-' + login.code
    );
    console.log('confirmed-buyer-authenticated');
    return access_token;
  }
  throw new Stop('staging-email-still-unconfirmed');
}
const status = (token) =>
  call(relay + 'subscriptions/status', undefined, token);
const gated = (r) =>
  r.code === 403 && r.json.error?.code === 'BETA_ACCESS_REQUIRED';
async function waitForAdmission(token) {
  for (let i = 0; i < 30; i++) {
    const r = await status(token);
    if (gated(r) || r.code === 503) {
      await sleep(25000);
      continue;
    }
    const s = r.json;
    check(
      r.code === 200 &&
        s.role === 'homeowner' &&
        s.earlyAccess?.eligible === false &&
        !s.trial &&
        (!s.subscription || s.subscription.status === 'free') &&
        s.requiresSubscription === true,
      'ineligible-status-' + r.code
    );
    console.log('fresh-homeowner-no-trial-or-grant');
    return;
  }
  throw new Stop('admission-timeout');
}

const stages = [
  'Launch app',
  'email-input',
  'password-input',
  'home-screen',
  'profile-scroll',
  'Subscription',
  'Available Plans',
  'Review offer',
  'Review Agency',
  'Continue',
  'Trial confirmed',
  'Homeowner Agency',
  'First charge on',
  'Cancel Subscription',
];
const observations = [
  'Incorrect email or password',
  'login-error-banner',
  'Email not verified',
  'Skip for now',
  'Sign in to an existing account',
  'Welcome',
  'Not Now',
  'Save Password',
  'beta access',
  'Verification code',
  'Confirm your email',
  'Too many attempts',
  'Check status',
  'Failed to load subscription',
  'Your early-user benefits are active',
  'timed out',
  'checkout.stripe.com',
  'Test mode',
  'Sandbox',
  'sign in to Chrome',
  'Welcome to Chrome',
  'Card number',
  'MM / YY',
  'CVC',
  'Cardholder name',
  'Start trial',
  'Complete authentication',
  'Fail authentication',
  'Return to Mintenance',
  'Log in to Vercel',
  'Security check',
  'Checking trial status',
  'remaining in trial',
  'Review Landlord',
  'Screen Error',
  '£49.99',
];
function maestro(args, params = {}) {
  const safe = Object.fromEntries(
    Object.entries(env).filter(([k]) =>
      /^(?:PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_ALL|JAVA_HOME|ANDROID_HOME|ANDROID_SDK_ROOT|ANDROID_AVD_HOME|ANDROID_SERIAL|DEVELOPER_DIR|TMPDIR|TMP|TEMP|CI|MAESTRO_CLI_NO_ANALYTICS|MAESTRO_CLI_NO_UPDATE_CHECK|MAESTRO_CLI_NO_CLOUD|MAESTRO_DRIVER_STARTUP_TIMEOUT)$/.test(
        k
      )
    )
  );
  return spawnSync(
    'maestro',
    [...(ios ? ['--device', env.QA_DEVICE] : []), ...args],
    {
      env: { ...safe, ...params },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: args[0] === 'hierarchy' ? 60000 : 390000,
      maxBuffer: 8 * 1024 * 1024,
    }
  );
}
function screen() {
  const raw = maestro(['hierarchy']).stdout || '';
  console.log(
    'Visible controls',
    [...stages, ...observations].filter((t) => raw.includes(t))
  );
}
function flow(step, params) {
  const result = maestro(
    [
      'test',
      '-e',
      'APP_ID=' + env.APP_ID,
      'scripts/ci/checkout-buyer-' + step + '.yaml',
    ],
    params
  );
  if (result.status !== 0) {
    const lines = ((result.stdout || '') + (result.stderr || '')).split('\n');
    console.log(
      'Completed controls',
      stages.filter((t) =>
        lines.some((l) => l.includes(t) && l.includes('COMPLETED'))
      )
    );
    throw new Stop(step + '-device-check-failed');
  }
  console.log('installed-' + step + '-passed');
}

async function inspectTrial(token) {
  for (let i = 0; i < 9; i++) {
    const r = await status(token).catch(() => null);
    if (!r || r.code >= 500) {
      await sleep(6000);
      continue;
    }
    check(
      r.code === 200 &&
        r.json.role === 'homeowner' &&
        r.json.earlyAccess?.eligible === false,
      'buyer-status-' + r.code
    );
    const { subscription: s, trial } = r.json;
    if (s && s.status !== 'free' && s.status !== 'incomplete') {
      check(
        s.planType === 'agency' && s.status === 'trial',
        'unexpected-test-plan'
      );
      return { s, trial };
    }
    if (i === 8) return null;
    await sleep(6000);
  }
  throw new Stop('cleanup-state-unavailable');
}
async function stopRenewal(token) {
  const before = await inspectTrial(token);
  if (!before) {
    console.log('no-subscription-to-cancel');
    return;
  }
  if (!before.s.cancelAtPeriodEnd) {
    const canceled = await call(
      relay + 'subscriptions/cancel',
      { cancelAtPeriodEnd: true },
      token
    ).catch(() => null);
    console.log('staging-cancel-http', canceled?.code);
  }
  for (let i = 0; i < 8; i++) {
    const after = await status(token).catch(() => null);
    if (
      after?.code === 200 &&
      after.json.subscription?.id === before.s.id &&
      after.json.subscription.cancelAtPeriodEnd === true
    ) {
      console.log('test-renewal-disabled');
      return;
    }
    await sleep(5000);
  }
  throw new Stop('verify-cancellation-immediately');
}
async function run() {
  guard();
  const address = readFileSync('docs/RETENTION_ROADMAP_2026.md', 'utf8').match(
    /\bgloire@mintenance\.co\.uk\b/i
  )?.[0];
  check(address, 'company-address-unverified');
  const email = address.toLowerCase().replace(
    '@',
    // Reuse the two preissued invitations, including on an infrastructure retry.
    '+trialqa' + (ios ? 'ios' : 'android') + '53201512146@'
  );
  // Avoid accidentally generating sequences rejected by the normal signup policy.
  let password;
  do {
    password = 'Qz7-' + randomBytes(16).toString('hex');
  } while (
    /012|123|234|345|456|567|678|789|abc|bcd|cde|def|(.)\1\1/.test(password)
  );
  if (!ios) {
    // Warm up the fresh browser separately from the payment session.
    const warm = maestro(['test', 'scripts/ci/checkout-buyer-chrome.yaml']);
    console.log('Chrome first-run checks', warm.status === 0);
  }
  const token = await register(email, password);
  await waitForAdmission(token);
  try {
    let outcome, problem;
    try {
      flow('open', {
        MAESTRO_FIXTURE_EMAIL: email,
        MAESTRO_FIXTURE_PASSWORD: password,
      });
      password = undefined;
      const tab = ios
        ? null
        : await require('./checkout-android-tab.cjs').runAndroidTab();
      outcome = tab ?? (await runCard());
      console.log('verified-challenge-return', outcome);
    } catch (error) {
      screen();
      problem = error;
      report(error);
    }
    // Always check the account independently, even on a protected browser return.
    const active = await inspectTrial(token);
    if (active) {
      const { s, trial } = active;
      console.log('test-trial-present');
      try {
        flow('resume');
      } catch (error) {
        screen();
        throw error;
      }
      check(
        trial?.isTrialActive === true &&
          trial.daysRemaining === 30 &&
          Date.parse(trial.trialEndsAt) - Date.parse(trial.trialStartedAt) ===
            30 * 86400000 &&
          s.billingCycle === 'monthly' &&
          Number(s.amount) === 49.99 &&
          s.currency.toLowerCase() === 'gbp' &&
          s.cancelAtPeriodEnd === false,
        'trial-dates-or-terms-mismatch'
      );
      console.log('30-day-agency-trial-confirmed-in-app-and-api');
    }
    if (problem) throw problem;
    check(active, 'no-active-trial');
    check(
      outcome === 'app-return',
      'vercel-return-needs-separate-verification'
    );
  } finally {
    await stopRenewal(token);
    await call('/auth/v1/logout?scope=local', {}, token).catch(() => null);
  }
}
function report(error) {
  if (
    error instanceof Stop ||
    /^[a-z]+(?:-[a-z]+)+$/.test(error?.message || '')
  )
    console.error(error.message);
  else console.error('private-buyer-step-failed');
}
run().catch((error) => {
  report(error);
  process.exitCode = 1;
});
