// Check the browser tooling on a loopback-only page before enrolling a buyer.
// No identity, live URL, secret or payment field is used for this test.
const { createServer } = require('node:http');
const { spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const { preflightAndroidTab } = require('./checkout-android-tab.cjs');
async function run() {
  const e = process.env;
  if (
    process.platform !== 'linux' ||
    e.GITHUB_ACTIONS !== 'true' ||
    e.GITHUB_REPOSITORY !== 'Mintenance-LTD/mintenance' ||
    e.GITHUB_REF !== 'refs/heads/qa/trial-20270101' ||
    e.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    e.EXPO_TOKEN ||
    e.STAGING_CLIENT_KEY ||
    e.APP_ID !== 'com.mintenance.app.staging'
  )
    throw Error('wrong-job');
  const invoke = (bin, args) =>
    spawnSync(bin, args, { stdio: 'pipe', timeout: 145000, encoding: 'utf8' });
  const adb = (...args) => invoke('adb', ['-e', ...args]);
  if (!/^emulator-\d+$/.test(adb('get-serialno').stdout?.trim()))
    throw Error('emulator-required');
  const warm = invoke('maestro', [
    'test',
    'scripts/ci/checkout-buyer-chrome.yaml',
  ]);
  console.log('emulator-chrome-setup', warm.status === 0);
  let localPageLoaded = false;
  const server = createServer((req, res) => {
    if (
      req.method !== 'GET' ||
      req.url !== '/buyer-test' ||
      req.headers.host !== '127.0.0.1:8940'
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    localPageLoaded = true;
    res.writeHead(200, {
      'content-type': 'text/html',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'",
    });
    res.end(
      '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><h1>Test browser</h1><label>Test field <input type="text"></label>'
    );
  });
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(8940, '127.0.0.1', resolve)
  );
  let mapped = false;
  try {
    if (adb('reverse', 'tcp:8940', 'tcp:8940').status !== 0)
      throw Error('loopback-unavailable');
    mapped = true;
    for (let n = 0; n < 3; n++) {
      if (n) {
        // Only restart the disposable browser before signup. No Stripe session exists.
        adb('shell', 'am', 'force-stop', 'com.android.chrome');
        await sleep(3500);
        invoke('maestro', ['test', 'scripts/ci/checkout-buyer-chrome.yaml']);
      }
      if (
        adb(
          'shell',
          'am',
          'start',
          '-W',
          '-a',
          'android.intent.action.VIEW',
          '-d',
          'http://127.0.0.1:8940/buyer-test',
          '-p',
          'com.android.chrome'
        ).status !== 0
      )
        throw Error('test-tab-open-failed');
      await sleep(7500);
      const screen = invoke('maestro', ['hierarchy']).stdout || '';
      console.log(
        'Visible test controls',
        [
          'Test browser',
          'Test field',
          '127.0.0.1',
          'Welcome to Chrome',
          'Sign in to Chrome',
          'No thanks',
          'Skip',
          'Not now',
          'Use without an account',
          'Use Chrome without an account',
          'Chrome isn’t responding',
          'Wait',
          'Search engine',
          'Verify',
        ].filter((x) => screen.includes(x))
      );
      if (await preflightAndroidTab().catch(() => false)) {
        console.log('emulator-text-control-verified');
        return;
      }
      if (
        localPageLoaded &&
        screen.includes('Test browser') &&
        screen.includes('Test field')
      ) {
        const test = invoke('maestro', [
          'test',
          'scripts/ci/checkout-buyer-field.yaml',
        ]);
        if (test.status === 0) {
          console.log('emulator-typed-test-control-verified');
          return;
        }
      }
    }
    throw Error('cannot-drive-browser');
  } finally {
    if (mapped) adb('reverse', '--remove', 'tcp:8940');
    server.closeAllConnections();
    server.close();
    adb('shell', 'input', 'keyevent', 'KEYCODE_HOME');
  }
}
run().catch((e) => {
  console.error(
    /^[a-z-]+$/.test(e?.message || '') ? e.message : 'preflight-failed'
  );
  process.exitCode = 1;
});
