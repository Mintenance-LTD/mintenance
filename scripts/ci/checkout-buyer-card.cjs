// Called only after the staging runner has verified the test account, customer,
// open Agency Checkout session and installed build. Never open a URL here.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

const domain =
  /^(?:(?:secure|address|website|connection is secure)[, :]+)?(?:https:\/\/)?checkout\.stripe\.com(?:\/[^\s]*)?(?:[, :]+(?:secure|address|website|connection is secure))?$/i;
const sandbox = /^(?:stripe[ ,:]+|mintenance[ ,:]+)?(?:test mode|sandbox)$/i;
const challenge =
  /verify (?:that )?you(?: are|'re|’re) (?:a )?human|security check|captcha challenge|complete the captcha|checking your browser|confirm you are human|verify (?:your identity|it.s you)|(?:enter|send|resend) (?:a |the |your )?(?:[0-9]-digit )?(?:code|otp)|one.time (?:password|code|passcode)|verification code|not a robot|confirm your phone|enter your pin|^(?:otp|captcha|hcaptcha|recaptcha)$/i;
const failed =
  /authentication (?:failed|unsuccessful)|couldn.t authenticate|unable to authenticate|your card was declined|invalid card|your card number is (?:incorrect|incomplete)/i;
const complete = /^Complete authentication$/i;
const reject = /^Fail authentication$/i;
const submit =
  /^(?:start(?: your| my| a)?(?: 30[- ]day)?(?: free)? trial|try (?:for )?free|subscribe|confirm subscription|set up payment method)(?: now| today)?$/i;
const number =
  /^(?:card number|1234[ -]?1234[ -]?1234[ -]?1234)(?:[, :]+.*)?$/i;
const expiry =
  /^(?:(?:expiration|expiry|exp\.?) date|mm\s*\/\s*yy(?:yy)?|card expiry)(?:[, :]+.*)?$/i;
const cvc = /^(?:cvc|cvv|security code|card security code)(?:[, :]+.*)?$/i;
const cardName =
  /^(?:cardholder name|name on card|full name on card|cardholder.s name)(?:[, :]+.*)?$/i;
const postal =
  /^(?:postal code|postcode|post code|zip(?: code)?)(?:[, :]+.*)?$/i;
const card =
  /^(?:pay with )?(?:(?:credit (?:or|\/) debit |credit |debit )?card)$/i;

// Only fixed expressions, never text or IDs extracted from the hierarchy,
// are used to generate a flow. Do not retry even a single tap.
const selector = (pattern) => ({ text: '(?i)' + pattern.source });
const tap = (target) => ({ tapOn: { ...target, retryTapIfNoChange: false } });
const visible = (pattern) => ({ assertVisible: selector(pattern) });
const noChallenge = {
  assertNotVisible: { text: '(?is).*(?:' + challenge.source + ').*' },
};
const scroll = (element) => ({
  scrollUntilVisible: {
    element,
    direction: 'DOWN',
    timeout: 16000,
    visibilityPercentage: 70,
  },
});
const guard = [visible(domain), visible(sandbox), noChallenge];

class CardStop extends Error {}
function stop(label) {
  throw new CardStop(label);
}

// Read only public UI attributes in memory. An invalid or empty hierarchy is
// not proof of a page. Raw output and provider errors must never reach stdout.
function classify(raw, ios) {
  const clean = raw.replace(/\x1b\[[0-9;]*m/g, '');
  const root = JSON.parse(
    clean.slice(clean.indexOf('{'), clean.lastIndexOf('}') + 1)
  );
  const rows = [];
  function visit(node, inContent = false) {
    const a = node.attributes || {};
    if (String(a.visible) === 'false' || String(a.displayed) === 'false')
      return;
    const id = String(a['resource-id'] || a.resourceId || a.identifier || '');
    const web =
      inContent || /webview|web content/i.test(String(a.class || a.type || ''));
    const values = [
      a.text,
      a.accessibilityText,
      a['content-desc'],
      a.hintText,
      a.label,
      a.value,
    ]
      .filter((value) => typeof value === 'string')
      .map((value) => value.replace(/\s+/g, ' ').trim());
    if (id || values.length) rows.push({ id, values, web });
    for (const child of node.children || []) visit(child, web);
  }
  visit(root);
  if (!rows.length) stop('browser-hierarchy-unavailable');
  const has = (pattern) =>
    rows.some(({ values }) => values.some((text) => pattern.test(text)));
  const byId = (pattern) => rows.some(({ id }) => pattern.test(id));
  const chrome = byId(/^(?:com\.android\.chrome|org\.chromium\.chrome):id\//i);
  const safari =
    has(/^Done$/i) &&
    has(
      /^(?:Page menu|Page Settings|Show Reader|Share|Address|Website View Options)$/i
    );
  const checkout = rows.some(
    ({ id, values, web }) =>
      !web &&
      values.some((text) => domain.test(text)) &&
      (ios
        ? safari ||
          /address|urlfield|urlbar|^url$|locationbar|browserurl/i.test(id)
        : chrome &&
          /(?:url_bar|url_text|title_origin|location_bar|custom_tabs_toolbar)$/i.test(
            id
          ))
  );
  return { has, byId, chrome, checkout, test: has(sandbox) };
}

function device(env, ios, temp) {
  // Do not hand fixture passwords, API keys or CI credentials to Maestro.
  const allowed = [
    'PATH',
    'HOME',
    'USER',
    'LOGNAME',
    'SHELL',
    'LANG',
    'LC_ALL',
    'JAVA_HOME',
    'ANDROID_HOME',
    'ANDROID_SDK_ROOT',
    'ANDROID_AVD_HOME',
    'ANDROID_SERIAL',
    'DEVELOPER_DIR',
    'TMPDIR',
    'TMP',
    'TEMP',
    'CI',
    'MAESTRO_DRIVER_STARTUP_TIMEOUT',
  ];
  const child = Object.fromEntries(
    allowed.filter((key) => env[key]).map((key) => [key, env[key]])
  );
  Object.assign(child, {
    MAESTRO_CLI_NO_ANALYTICS: '1',
    MAESTRO_CLI_NO_UPDATE_CHECK: '1',
    MAESTRO_CLI_NO_CLOUD: 'true',
    NO_COLOR: '1',
  });
  const invoke = (args, label) => {
    const result = spawnSync(
      'maestro',
      [...(env.QA_DEVICE ? ['--device', env.QA_DEVICE] : []), ...args],
      {
        env: child,
        cwd: temp,
        stdio: ['ignore', 'pipe', 'pipe'],
        encoding: 'utf8',
        timeout: 150_000,
        maxBuffer: 8 * 1024 * 1024,
      }
    );
    if (result.status !== 0 || result.error) stop(label);
    return result.stdout;
  };
  function flow(label, commands) {
    // JSON command objects are also YAML. Keep even the synthetic inputs,
    // Maestro diagnostics and automatic failure artifacts private.
    const file = path.join(temp, 'step.yaml');
    fs.writeFileSync(
      file,
      'appId: ' +
        env.APP_ID +
        '\n---\n' +
        commands.map((command) => '- ' + JSON.stringify(command)).join('\n') +
        '\n',
      { mode: 0o600 }
    );
    invoke(
      [
        'test',
        '--debug-output',
        path.join(temp, 'debug'),
        '--test-output-dir',
        path.join(temp, 'results'),
        file,
      ],
      label
    );
  }
  function inspect() {
    const screen = classify(
      invoke(['hierarchy'], 'browser-hierarchy-unavailable'),
      ios
    );
    if (screen.has(/checkout\.stripe\.com\/.*cs_live_/i))
      stop('checkout-mode-conflict');
    if (screen.has(challenge)) stop('interactive-verification');
    if (screen.has(failed)) stop('card-authentication-failed');
    return screen;
  }
  return { flow, inspect };
}

async function checkoutScreen({ flow, inspect }, ios) {
  const deadline = Date.now() + 100_000;
  const skipped = new Set();
  let label = 'checkout-not-visible';
  do {
    const screen = inspect();
    if (screen.checkout && screen.test) return screen;
    if (screen.checkout) label = 'test-mode-not-visible';
    if (screen.test) label = 'checkout-domain-not-visible';
    if (
      !ios &&
      screen.chrome &&
      !screen.checkout &&
      !screen.test &&
      screen.has(
        /welcome to chrome|sign in to chrome|turn on sync|make chrome your own|get more from chrome|chrome notifications/i
      )
    ) {
      const decline = [
        /^Use (?:Chrome )?without an account$/i,
        /^No thanks$/i,
        /^Skip$/i,
      ].find(screen.has);
      if (!decline || skipped.has(decline.source)) stop('chrome-setup-blocked');
      skipped.add(decline.source);
      flow('chrome-skip-failed', [noChallenge, tap(selector(decline))]);
      continue;
    }
    await sleep(1800);
  } while (Date.now() < deadline);
  stop(label);
}

const fields = {
  number: [
    number,
    /^(?:.*:id\/)?(?:cardNumber|Field-numberInput|cardnumber)$/i,
    '4000002500003155',
  ],
  expiry: [
    expiry,
    /^(?:.*:id\/)?(?:cardExpiry|Field-expiryInput|exp-date)$/i,
    '1234',
  ],
  cvc: [cvc, /^(?:.*:id\/)?(?:cardCvc|Field-cvcInput|cardcvc)$/i, '123'],
  name: [
    cardName,
    /^(?:.*:id\/)?(?:billingName|Field-nameInput|cardholderName)$/i,
    'Mintenance Test',
  ],
};
function field(screen, key) {
  const [text, id, value] = fields[key];
  const target = screen.byId(id) ? { id: '(?i)' + id.source } : selector(text);
  return [
    scroll(target),
    noChallenge,
    tap(target),
    noChallenge,
    { inputText: value },
    'waitForAnimationToEnd',
  ];
}

async function enterCard(client, ios) {
  const { flow, inspect } = client;
  let screen = await checkoutScreen(client, ios);
  console.log('checkout-test-mode-visible');
  if (
    !screen.has(number) &&
    !screen.byId(fields.number[1]) &&
    screen.has(card)
  ) {
    flow('card-option-unavailable', [
      ...guard,
      tap(selector(card)),
      'waitForAnimationToEnd',
    ]);
    screen = inspect();
  }
  if (!screen.test || !screen.checkout) stop('checkout-proof-lost');
  flow('test-card-fields-unavailable', [
    ...guard,
    ...field(screen, 'number'),
    ...field(screen, 'expiry'),
    ...field(screen, 'cvc'),
    'hideKeyboard',
  ]);
  console.log('checkout-card-fields-entered');
  screen = inspect();
  if (!screen.checkout) stop('checkout-domain-lost');
  if (screen.has(cardName) || screen.byId(fields.name[1])) {
    flow('cardholder-unavailable', [
      ...guard,
      ...field(screen, 'name'),
      'hideKeyboard',
    ]);
    screen = inspect();
  }
  if (screen.has(postal)) {
    if (!screen.checkout || !screen.test) stop('checkout-proof-lost');
    const code = screen.has(/^United States(?: of America)?$|^zip(?: code)?$/i)
      ? '10001'
      : screen.has(/^United Kingdom$|^Great Britain$|^post ?code$/i)
        ? 'M1 1AE'
        : null;
    if (!code) stop('billing-country-unverified');
    const target = selector(postal);
    flow('billing-postcode-unavailable', [
      ...guard,
      scroll(target),
      tap(target),
      noChallenge,
      { inputText: code },
      'hideKeyboard',
    ]);
    screen = inspect();
  }
  if (!screen.checkout || screen.has(/required field|incomplete|invalid card/i))
    stop('checkout-form-unverified');
  const button = selector(submit);
  flow('trial-submit-unavailable', [
    visible(domain),
    noChallenge,
    scroll(button),
    noChallenge,
    tap(button),
  ]);
  console.log('checkout-submitted-once');
}

async function confirmCard({ flow, inspect }) {
  const deadline = Date.now() + 110_000;
  let attempted = false;
  do {
    const { has, checkout } = inspect();
    const returned = has(/^Return to Mintenance$/i);
    const protectedReturn = has(
      /^(?:log in to vercel|sign in to vercel|vercel authentication|deployment protection)$/i
    );
    if (protectedReturn || returned) {
      if (!attempted) stop('return-without-test-authentication');
      return protectedReturn ? 'protected-return' : 'app-return';
    }
    if (!attempted && checkout && has(complete) && has(reject)) {
      attempted = true;
      flow('simulator-confirmation-failed', [
        visible(domain),
        visible(complete),
        visible(reject),
        noChallenge,
        tap(selector(complete)),
      ]);
      console.log('checkout-simulator-confirmed');
    }
    await sleep(1600);
  } while (Date.now() < deadline);
  stop(attempted ? 'return-not-visible' : 'simulator-pair-not-visible');
}

async function runCard() {
  const env = process.env;
  const ios = process.platform === 'darwin';
  if (
    env.GITHUB_ACTIONS !== 'true' ||
    env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    env.GITHUB_REPOSITORY !== 'Mintenance-LTD/mintenance' ||
    env.GITHUB_REF !== 'refs/heads/qa/trial-20270101' ||
    env.GITHUB_EVENT_NAME !== 'push' ||
    !env.RUNNER_TEMP ||
    !path.isAbsolute(env.RUNNER_TEMP) ||
    env.APP_ID !==
      (ios ? 'com.mintenance.app' : 'com.mintenance.app.staging') ||
    (ios
      ? !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(
          env.QA_DEVICE || ''
        )
      : process.platform !== 'linux' ||
        (env.QA_DEVICE && !/^emulator-\d+$/.test(env.QA_DEVICE)))
  )
    stop('unverified-device-job');
  let temp;
  try {
    temp = fs.mkdtempSync(path.join(env.RUNNER_TEMP, 'private-card-'));
    const client = device(env, ios, temp);
    await enterCard(client, ios);
    return await confirmCard(client);
  } catch (error) {
    if (error instanceof CardStop) throw error;
    stop('card-device-check-failed');
  } finally {
    if (temp) {
      try {
        fs.rmSync(temp, { recursive: true, force: true });
      } catch {
        stop('private-checkout-cleanup-failed');
      }
    }
  }
}

module.exports = { runCard };
