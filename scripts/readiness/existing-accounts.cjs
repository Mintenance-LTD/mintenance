// Opt-in check on the protected QA alias. No signups, test-auth bypass,
// screenshots, storage state files, provider calls or business mutations.
const { chromium } = require('playwright');
const origin = 'https://mintenance-native-qa-mintenance.vercel.app';
const stage = 'https://pzothyoipifjwnypzcuv.supabase.co';
const env = process.env;
let phase = 'configuration';

function check(value) {
  if (!value) throw new Error('QA assertion failed');
}

async function verify(browser, role, headers) {
  const name = 'QA_' + role.toUpperCase();
  const email = env[name + '_EMAIL'];
  const password = env[name + '_PASSWORD'];
  phase = role + ' fixture';
  check(email && password);
  const context = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 1440, height: 960 },
    acceptDownloads: false,
  });
  const errors = [];
  let login = false;
  try {
    await context.routeWebSocket('**/*', (socket) => socket.close());
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      const signingIn =
        url.pathname === '/api/auth/login' &&
        request.method() === 'POST' &&
        !login;
      if (!signingIn && !['GET', 'HEAD'].includes(request.method()))
        return route.abort();
      if (signingIn) login = true;
      try {
        const response = await route.fetch({
          headers: { ...request.headers(), ...headers },
          maxRedirects: 0,
          timeout: 35000,
        });
        const loc = response.headers().location;
        if (loc && new URL(loc, url).origin !== origin) return route.abort();
        if (response.status() >= 500) errors.push('service');
        return await route.fulfill({ response });
      } catch {
        if (request.isNavigationRequest() || signingIn)
          errors.push('transport');
        await route.abort().catch(() => undefined);
      }
    });
    const page = await context.newPage();
    page.on('pageerror', () => errors.push('client'));
    page.setDefaultTimeout(25000);
    phase = role + ' sign-in page';
    const initial = await page.goto(origin + '/login', {
      waitUntil: 'domcontentloaded',
    });
    check(initial?.ok() && page.url() === origin + '/login');
    const reject = page.getByRole('button', {
      name: 'Reject Non-Essential',
      exact: true,
    });
    // The consent overlay mounts after hydration on a fresh context.
    await reject.click({ timeout: 35000 });
    phase = role + ' form';
    await page.locator('#login-email').fill(email);
    await page.locator('#login-password').fill(password);
    check(page.url() === origin + '/login');
    const [result] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url() === origin + '/api/auth/login' &&
          r.request().method() === 'POST'
      ),
      page.locator('form button[type="submit"]').first().click(),
    ]);
    phase = role + ' login status ' + result.status();
    check(result.ok());
    const auth = await result.json();
    phase = role + ' verification';
    check(
      !auth.requiresMfa && !auth.requiresMfaSetup && auth.user?.role === role
    );
    const dashboard =
      role === 'homeowner' ? '/dashboard' : '/contractor/dashboard-enhanced';
    phase = role + ' dashboard';
    await page.waitForURL(origin + dashboard + '**', { timeout: 45000 });
    await page.locator('h1:visible, h2:visible').first().waitFor();
    const session = await context.request.get(origin + '/api/auth/session', {
      headers,
      maxRedirects: 0,
    });
    phase = role + ' signed-in session ' + session.status();
    check(session.ok());
    const profile = (await session.json()).user;
    check(
      profile?.id &&
        profile.role === role &&
        profile.email?.toLowerCase() === email.toLowerCase()
    );
    console.log('Verified', role, 'sign-in and dashboard');
    const paths =
      role === 'homeowner'
        ? [
            '/api/jobs',
            '/api/properties',
            '/api/safety',
            '/api/jobs/travel',
            '/api/assessments/availability',
          ]
        : ['/api/jobs', '/api/safety'];
    for (const path of paths) {
      const response = await context.request.get(origin + path, {
        headers,
        maxRedirects: 0,
      });
      phase = role + ' ' + path + ' ' + response.status();
      check(
        response.ok() &&
          response.headers()['content-type']?.includes('application/json')
      );
      console.log('Verified', phase);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    phase = role + ' phone dashboard';
    await page.locator('h1:visible, h2:visible').first().waitFor();
    check(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1
      )
    );
    if (role === 'homeowner') {
      phase = 'homeowner property list';
      const properties = await page.goto(origin + '/properties', {
        waitUntil: 'domcontentloaded',
      });
      check(properties?.ok() && new URL(page.url()).pathname === '/properties');
      await page.locator('h1:visible').first().waitFor();
    }
    phase = role + ' client and server consistency ' + errors.length;
    check(errors.length === 0);
    console.log('Verified', role, 'protected phone layout');
  } finally {
    // The global logout endpoint revokes other test devices as well.
    await context.close();
  }
}

async function run() {
  check(
    env.GITHUB_ACTIONS === 'true' &&
      env.GITHUB_REPOSITORY === 'Mintenance-LTD/mintenance' &&
      env.GITHUB_REF === 'refs/heads/qa/readiness-20261224' &&
      env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') === origin &&
      env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') === stage &&
      env.VERCEL_ENV === 'preview' &&
      env.VERCEL_OIDC_TOKEN &&
      /^[a-f0-9]{40}$/.test(env.QA_EXPECTED_BUILD)
  );
  const headers = { 'x-vercel-trusted-oidc-idp-token': env.VERCEL_OIDC_TOKEN };
  phase = 'protected target';
  const version = await fetch(origin + '/api/version', {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(30000),
  });
  check(version.ok && (await version.json()).buildId === env.QA_EXPECTED_BUILD);
  phase = 'browser';
  const browser = await chromium.launch({
    env: { PATH: env.PATH, HOME: env.HOME, LANG: 'en_GB.UTF-8' },
  });
  let failures = 0;
  try {
    for (const role of ['homeowner', 'contractor']) {
      try {
        await verify(browser, role, headers);
      } catch {
        console.error('Signed-in QA stopped at', phase);
        failures++;
      }
    }
  } finally {
    await browser.close();
  }
  if (failures) process.exitCode = 1;
}
run().catch(() => {
  console.error('Signed-in QA stopped at', phase);
  process.exitCode = 1;
});
