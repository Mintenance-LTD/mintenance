// Opt-in only. No real email, saved sessions, screenshots or browser traces.
// The installed client and the web form must use the same protected staging API.
const { createClient } = require('@supabase/supabase-js');
const { chromium } = require('playwright');
const { randomUUID, randomBytes } = require('node:crypto');
const env = process.env;
const url = 'https://pzothyoipifjwnypzcuv.supabase.co';
const base = 'https://mintenance-native-qa-mintenance.vercel.app';
let uid, browser;
const oidc = env.VERCEL_OIDC_TOKEN;
let step = 'staging preflight';
function ok(test, label) {
  step = label;
  if (!test) throw Error();
  console.log('Pass', step);
}
const fresh = () =>
  'Mh7!' +
  randomBytes(29)
    .toString('hex')
    .replace(/[0-9a]/g, (c) => String.fromCharCode(75 + parseInt(c, 16)));
async function run() {
  ok(
    process.argv[2] === '--isolated-staging' &&
      env.VERCEL_ENV !== 'production' &&
      url === env.NEXT_PUBLIC_SUPABASE_URL &&
      env.SUPABASE_SERVICE_ROLE_KEY &&
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    'isolated QA'
  );
  const opts = {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  };
  const admin = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, opts),
    user = createClient(url, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, opts);
  const check = await admin.rpc('password_guard_ready');
  ok(check.data === true, 'staging guard active');
  const email = 'guard-' + randomUUID() + '@example.invalid',
    initial = fresh(),
    next = fresh();
  ok(!!oidc, 'local preview identity');
  step = 'browser';
  browser = await chromium.launch({
    ...(process.platform === 'win32' ? { channel: 'msedge' } : {}),
    headless: true,
    env: Object.fromEntries(
      [
        'SystemRoot',
        'LOCALAPPDATA',
        'USERPROFILE',
        'TEMP',
        'PATH',
        'HOME',
        'LANG',
        'TMPDIR',
      ]
        .filter((name) => env[name])
        .map((name) => [name, env[name]])
    ),
  });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin === base)
      return route.continue({
        headers: {
          ...route.request().headers(),
          'x-vercel-trusted-oidc-idp-token': oidc,
        },
      });
    if (u.origin === url && !route.request().redirectedFrom())
      return route.continue();
    return route.abort();
  });
  let page = await context.newPage();
  page.setDefaultTimeout(18000);
  try {
    let status = await page.goto(base + '/reset-password');
    ok(status.status() === 200, 'protected preview browser access');
    step = 'signup broker';
    const post = async (password) =>
      fetch(
        url + '/functions/v1/mobile-api-relay/api/auth/check-password-breach',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          redirect: 'error',
          body: JSON.stringify({ password, signupEmail: email }),
        }
      );
    let bad = await post('Password1!');
    ok(
      bad.status === 400 && /breach/i.test((await bad.json()).error?.message),
      'known breach rejected by relay'
    );
    const chk = await post(initial),
      result = await chk.json();
    ok(
      chk.status === 200 &&
        result.authUrl === url &&
        result.checked === true &&
        result.isBreached === false &&
        /^Mw1![a-f0-9]{64}$/.test(result.ticket),
      'bound staging approval'
    );
    const approval = await admin.rpc('issue_registration_admission', {
      p_email: email,
      p_purpose: 'fixture',
    });
    ok(!approval.error && approval.data, 'synthetic account reservation');
    const created = await admin.auth.admin.createUser({
      id: approval.data,
      email,
      password: result.ticket,
      email_confirm: true,
      user_metadata: {
        role: 'homeowner',
        first_name: 'Staging',
        last_name: 'Fixture',
      },
    });
    if (
      created.data.user?.email === email &&
      created.data.user.id === approval.data
    )
      uid = created.data.user.id;
    ok(uid && !created.error, 'created confirmed synthetic staging fixture');
    let login = await user.auth.signInWithPassword({
      email,
      password: initial,
    });
    ok(login.data.user?.id === uid, 'initial sign-in');
    await user.auth.signOut();
    let g = await admin.auth.admin.generateLink({ type: 'recovery', email });
    ok(
      g.data.user?.id === uid && !!g.data.properties?.hashed_token,
      'unsent recovery'
    );
    let rec = await user.auth.verifyOtp({
      type: 'recovery',
      token_hash: g.data.properties.hashed_token,
    });
    ok(rec.data.user?.id === uid && rec.data.session, 'verified recovery');
    step = 'browser recovery form';
    const session = rec.data.session;
    await page.close();
    page = await context.newPage();
    await page.goto(
      base +
        '/reset-password#' +
        new URLSearchParams({
          type: 'recovery',
          access_token: session.access_token,
          refresh_token: session.refresh_token,
        })
    );
    async function submit(pass) {
      await page.locator('#reset-password').fill(pass);
      await page.locator('#reset-confirmPassword').fill(pass);
      let [res] = await Promise.all([
        page.waitForResponse(
          (r) => r.url() === base + '/api/auth/reset-password'
        ),
        page.locator('button[type=submit]').click(),
      ]);
      console.log('Form submit', res.status());
      return res;
    }
    let deny = await submit('Password1!');
    ok(deny.status() === 400, 'breach refused during recovery');
    await page
      .getByText(/appeared in a data breach/i)
      .first()
      .waitFor();
    ok(true, 'visible breach feedback');
    const allowed = await submit(next);
    ok(
      allowed.status() === 200 && (await allowed.json()).success,
      'valid browser reset'
    );
    await page.waitForURL(base + '/login**');
    ok(true, 'returns to login');
    const verify = await user.auth.signInWithPassword({
      email,
      password: next,
    });
    ok(verify.data.user?.id === uid, 'fresh sign-in after recovery');
    await user.auth.signOut();
  } finally {
    if (uid) {
      let old = step;
      const removed = await admin.auth.admin.deleteUser(uid);
      ok(!removed.error, 'fixture removed');
      step = old;
    }
  }
}
run()
  .catch(() => {
    console.error('Stopped at', step);
    process.exitCode = 1;
  })
  .finally(() => browser?.close());
