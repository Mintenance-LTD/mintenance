// Optional, for the verified staging Android Play emulator only. The runner
// independently verifies the customer, subscription and cancellation.
const { spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const checkout = 'https://checkout.stripe.com';
const js = 'https://js.stripe.com';
const qa = 'https://mintenance-native-qa-mintenance.vercel.app';

class Stop extends Error {}
function stop(label) {
  throw new Stop(label);
}

function adb(...args) {
  const env = Object.fromEntries(
    ['PATH', 'HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'TMPDIR']
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]])
  );
  const result = spawnSync('adb', ['-e', ...args], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    timeout: 12000,
  });
  return result.status === 0 ? result.stdout.trim() : null;
}

function allowed() {
  const e = process.env;
  return (
    process.platform === 'linux' &&
    e.GITHUB_ACTIONS === 'true' &&
    e.GITHUB_REPOSITORY === 'Mintenance-LTD/mintenance' &&
    e.GITHUB_EVENT_NAME === 'push' &&
    e.GITHUB_RUN_ATTEMPT === '1' &&
    e.GITHUB_REF === 'refs/heads/qa/trial-20270101' &&
    e.RUNNER_ENVIRONMENT === 'github-hosted' &&
    /^[0-9]{10,14}$/.test(e.GITHUB_RUN_ID || '') &&
    e.APP_ID === 'com.mintenance.app.staging' &&
    e.BUILD_ID === '8140ea18-88e5-4eb7-951c-37198ea428fc' &&
    !e.PWDEBUG &&
    !e.DEBUG &&
    !e.NODE_DEBUG
  );
}

function target(page) {
  if (!URL.canParse(page.url())) return null;
  const url = new URL(page.url());
  return url.origin === checkout &&
    !url.username &&
    !url.password &&
    /^\/c\/pay\/cs_test_[a-zA-Z0-9_]+\/?$/.test(url.pathname)
    ? url.pathname
    : null;
}
async function active(page) {
  return page.evaluate(
    () => document.visibilityState === 'visible' && document.hasFocus()
  );
}
async function badge(page) {
  return page
    .getByText(/^(?:(?:Mintenance|Stripe)[ ,:]+)?(?:Test mode|Sandbox)$/i)
    .filter({ visible: true })
    .first()
    .isVisible();
}
const fields = {
  number:
    'input[autocomplete~="cc-number"], input[name="cardnumber" i], #Field-numberInput, input[name="number"], input[aria-label*="card number" i], input[placeholder="1234 1234 1234 1234"], #cardNumber',
  expiry:
    'input[autocomplete~="cc-exp"], input[name="cardExpiry" i], #Field-expiryInput, input[name="exp-date"], input[name="expiry"], input[placeholder*="MM" i][placeholder*="YY" i], #cardExpiry',
  cvc: 'input[autocomplete~="cc-csc"], input[name="cardCvc" i], #Field-cvcInput, input[name="cvc"], input[name="cvv"], input[placeholder="CVC" i], #cardCvc',
  name: '#billingName, input[autocomplete~="cc-name"], input[name="billingName"], input[name="cardholderName"], #Field-nameInput, input[placeholder*="name on card" i]',
  country:
    'select#billingCountry, select[autocomplete~="country"], select[name="country"], select#Field-countryInput',
  postal:
    '#billingPostalCode, input[autocomplete~="postal-code"], input[name="postalCode"], #Field-postalCodeInput',
  address: 'input#billingAddressLine1, input[autocomplete~="address-line1"]',
  city: 'input#billingLocality, input[autocomplete~="address-level2"]',
  card: '#card-accordion-item-button, [data-testid="payment-method-card"], [data-testid="card-accordion-item-button"], button[value="card"], input[type="radio"][value="card"], label:has(input[value="card"]), [data-testid="payment-method-accordion-item-card"], label[for="payment-method-card"], [role="radio"][data-value="card"]',
  more: '[data-testid="show-more-payment-methods"]',
  submit:
    'button.SubmitButton, button[data-testid="hosted-payment-submit-button"], button[data-testid="submit-button"], button[type="submit"]',
};
const labels = {
  card: /^(?:(?:pay (?:with|by)|use|add) (?:a )?)?(?:credit (?:or|\/) debit |credit |debit )?card(?: payment)?$/i,
  more: /^(?:show (?:all |more )?|more |other |additional )payment (?:methods|options)$|^pay another way$/i,
  submit:
    /^(?:(?:start|begin|try|activate|claim)(?: your| my| a)?(?: 30[- ]day)?(?: free)? trial|try (?:for )?free|subscribe|confirm (?:subscription|setup|payment)|set up(?: payment method)?|pay £0(?:\.00)?)(?: now| today| for free)?(?:[.\s]|$)/i,
};
async function field(page, key) {
  for (const frame of page.frames()) {
    if (
      !URL.canParse(frame.url()) ||
      ![checkout, js].includes(new URL(frame.url()).origin)
    )
      continue;
    let loc = frame.locator(fields[key]);
    if (labels[key])
      for (const role of key === 'submit'
        ? ['button']
        : ['button', 'tab', 'radio', 'option'])
        loc = loc.or(frame.getByRole(role, { name: labels[key] }));
    if (key === 'submit')
      loc = loc.filter({
        hasNotText:
          /link|apple pay|google pay|klarna|paypal|sign in|continue with|pay with|verify|log in/i,
      });
    const visible = loc.filter({ visible: true }).first();
    if (await visible.isVisible()) return visible;
  }
  return null;
}
function simulator(url) {
  return (
    [checkout, js, 'https://hooks.stripe.com'].includes(url.origin) ||
    (url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^(?:[a-z0-9-]+\.)+stripe\.(?:com|network)$/.test(url.hostname) &&
      /sandbox|test|simulator/.test(url.hostname) &&
      /3ds|3d[-_]?secure|acs|auth/.test(url.hostname))
  );
}

// Inspect embedding geometry only. Do not query or interact with a CAPTCHA.
function rendered(el) {
  const box = el.getBoundingClientRect();
  if (
    el.clientWidth <= 1 ||
    el.clientHeight <= 1 ||
    box.width <= 1 ||
    box.height <= 1
  )
    return false;
  for (let node = el; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (
      style.opacity === '0' ||
      style.display === 'none' ||
      /hidden|collapse/.test(style.visibility)
    )
      return false;
  }
  return true;
}
async function interactive(frame) {
  const owners = await frame
    .locator('iframe[title*="captcha" i],iframe[src*="captcha" i]')
    .elementHandles();
  try {
    if (!owners.length) return false;
    for (let f = frame; f.parentFrame(); f = f.parentFrame()) {
      const host = await f.frameElement();
      try {
        if (!(await host.evaluate(rendered))) return false;
      } finally {
        await host.dispose();
      }
    }
    for (const owner of owners) if (await owner.evaluate(rendered)) return true;
    return false;
  } finally {
    await Promise.all(owners.map((el) => el.dispose()));
  }
}
async function inspect(page, id, afterSubmit = false) {
  if (target(page) !== id || !(await active(page))) stop('android-tab-changed');
  let blocked = false;
  for (const f of page.frames()) {
    if (!URL.canParse(f.url())) continue;
    const u = new URL(f.url());
    if (
      u.protocol !== 'https:' ||
      !/\.stripe\.(?:com|network)$/.test(u.hostname)
    )
      continue;
    try {
      if (await interactive(f)) blocked = true;
    } catch {
      // The Stripe payment frame was replaced. Do not act on a partial check.
      if (afterSubmit) return false;
      stop('android-form-changed');
    }
    if (/captcha/i.test(u.hostname + u.pathname)) continue;
    const prompt = f
      .getByText(
        /verify (?:that )?you(?: are|'re|’re) (?:a )?human|security check|complete the captcha|checking your browser|confirm you are human|verify (?:your identity|it.s you)|enter (?:the )?verification code|one.time (?:password|code)/i
      )
      .or(f.locator('input[autocomplete~="one-time-code"]'))
      .filter({ visible: true })
      .first();
    if (await prompt.isVisible()) stop('android-interactive-verification');
    if (
      await f
        .locator(
          '[aria-invalid="true"], [data-testid="payment-error"]:not(:empty)'
        )
        .filter({ visible: true })
        .first()
        .isVisible()
    )
      stop('android-card-validation');
  }
  if (blocked && !afterSubmit) stop('android-interactive-verification');
  return !blocked;
}
async function enter(page, id) {
  const check = async () => {
    await inspect(page, id);
    if (!(await badge(page))) stop('android-test-label-lost');
  };
  const until = Date.now() + 25000;
  let picked = false,
    expanded = false;
  while (!(await field(page, 'number'))) {
    if (Date.now() > until) stop('android-card-form-missing');
    await check();
    const choice = await field(page, 'card');
    const more = !choice && !expanded ? await field(page, 'more') : null;
    if (choice && !picked) {
      picked = true;
      if (
        (await choice.getAttribute('aria-checked', { timeout: 2000 })) !==
          'true' &&
        (await choice.getAttribute('aria-expanded', { timeout: 2000 })) !==
          'true'
      )
        await choice.click({ timeout: 5000 });
    } else if (more) {
      expanded = true;
      await more.click({ timeout: 5000 });
    }
    await sleep(350);
  }
  for (const [key, value] of [
    ['number', '4000002500003155'],
    ['expiry', '1234'],
    ['cvc', '123'],
    ['country', 'GB'],
    ['name', 'Mintenance Test'],
    ['address', '1 Test Street'],
    ['city', 'Manchester'],
    ['postal', 'M1 1AE'],
  ]) {
    // The static number field can be replaced when the hosted form loads.
    if (key === 'number') await sleep(1100);
    if (key === 'name') await sleep(450);
    let input = await field(page, key);
    if (['number', 'expiry', 'cvc'].includes(key)) {
      const end = Date.now() + 12000;
      while (
        Date.now() < end &&
        (!input ||
          !(await input.isEditable({ timeout: 1000 }).catch(() => false)))
      ) {
        await check();
        await sleep(500);
        input = await field(page, key);
      }
    }
    if (!input) {
      if (['number', 'expiry', 'cvc'].includes(key))
        stop('android-card-field-missing');
      continue;
    }
    await check();
    if (key === 'country') await input.selectOption(value, { timeout: 5000 });
    else await input.fill(value, { timeout: 5000 });
  }
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    await check();
    const button = await field(page, 'submit');
    if (button && (await button.isEnabled({ timeout: 2000 }))) {
      await button.focus({ timeout: 5000 });
      await check();
      if (
        !(await button.isVisible()) ||
        !(await button.isEnabled({ timeout: 2000 })) ||
        !(await button.evaluate((el) =>
          el.matches('button:focus, input[type="submit"]:focus')
        ))
      )
        stop('android-submit-not-focused');
      await button.press('Enter', { noWaitAfter: true, timeout: 15000 });
      return;
    }
    await sleep(400);
  }
  stop('android-submit-unavailable');
}
async function authenticate(page, id) {
  const deadline = Date.now() + 80000;
  do {
    if (await inspect(page, id, true)) {
      for (const frame of page.frames()) {
        if (!URL.canParse(frame.url())) continue;
        const u = new URL(frame.url());
        if (
          frame === page.mainFrame() ||
          !simulator(u) ||
          /captcha/i.test(u.hostname + u.pathname)
        )
          continue;
        const option = (name, selector) =>
          frame
            .getByRole('button', { name })
            .or(frame.getByRole('link', { name }))
            .or(frame.locator(selector))
            .filter({ visible: true });
        const ok = option(
          /^Complete authentication$/i,
          '#test-source-authorize-3ds'
        );
        const fail = option(/^Fail authentication$/i, '#test-source-fail-3ds');
        if (!(await ok.isVisible()) || !(await fail.isVisible())) continue;
        await sleep(350);
        if (!(await inspect(page, id, true))) break;
        if (
          !simulator(new URL(frame.url())) ||
          !(await ok.isVisible()) ||
          !(await fail.isVisible()) ||
          !(await ok.isEnabled({ timeout: 2000 }))
        )
          stop('android-simulator-changed');
        await ok.click({ timeout: 10000 });
        return;
      }
    }
    await sleep(500);
  } while (Date.now() < deadline);
  stop('android-simulator-unavailable');
}
async function returned(page) {
  const deadline = Date.now() + 65000;
  while (Date.now() < deadline) {
    const u = new URL(page.url());
    if (
      u.origin === 'https://vercel.com' &&
      /^\/(?:login|sso)(?:\/|$)/.test(u.pathname)
    )
      return 'protected-return';
    if (u.origin === qa) {
      if (
        await page
          .getByRole('heading', { name: 'Return to Mintenance', exact: true })
          .isVisible()
      )
        return 'app-return';
      if (
        await page
          .getByText(
            /^(?:log in to vercel|sign in to vercel|vercel authentication|deployment protection)$/i
          )
          .first()
          .isVisible()
      )
        return 'protected-return';
    }
    await sleep(550);
  }
  stop('android-return-unverified');
}
const probe = 'http://127.0.0.1:8940/buyer-test';

async function connect(chromium, port, flags) {
  // Android's Chrome socket exposes /devtools/browser directly. Keep the
  // public CDP HTTP discovery path for Chrome versions using a browser UUID.
  for (const direct of [true, false]) {
    const endpoint = direct
      ? 'ws://127.0.0.1:' + port + '/devtools/browser'
      : 'http://127.0.0.1:' + port;
    try {
      const browser = await chromium.connectOverCDP(endpoint, {
        noDefaults: true,
        timeout: 5000,
      });
      if (direct) flags.websocket = true;
      else flags.discovery = true;
      return browser;
    } catch (error) {
      flags.attachFailed = true;
      flags.timeout ||= error?.name === 'TimeoutError';
    }
  }
  return null;
}

async function verifyProbe(page, flags) {
  const title = page.getByRole('heading', {
    name: 'Test browser',
    exact: true,
  });
  const input = page
    .locator('input:not([type]),input[type="text"],textarea')
    .filter({ visible: true });
  flags.heading = await title.isVisible();
  flags.editable =
    (await input.count()) === 1 && (await input.isEditable({ timeout: 1500 }));
  if (
    !flags.heading ||
    !flags.editable ||
    !(await page.evaluate((u) => location.href === u, probe))
  )
    return false;
  await input.focus({ timeout: 3000 });
  flags.inputFocus = await input.evaluate((el) => el.matches(':focus'));
  flags.focused = await active(page);
  return (
    (await page.evaluate((u) => location.href === u, probe)) &&
    flags.inputFocus &&
    flags.focused &&
    (await title.isVisible()) &&
    (await input.isEditable({ timeout: 1500 }))
  );
}

async function withAndroidTab(preflight) {
  if (!allowed()) stop('android-job-unverified');
  const serial = adb('get-serialno');
  if (
    !/^emulator-\d+$/.test(serial || '') ||
    (process.env.QA_DEVICE && process.env.QA_DEVICE !== serial) ||
    adb('shell', 'getprop', 'ro.kernel.qemu') !== '1' ||
    !adb('shell', 'pm', 'path', 'com.android.vending')?.startsWith('package:')
  )
    stop('android-play-device-unverified');
  const flags = {
    preflight,
    driver: false,
    forward: false,
    websocket: false,
    discovery: false,
    attachFailed: false,
    timeout: false,
    disconnected: false,
    pages: false,
    target: false,
    visible: false,
    focused: false,
    heading: false,
    editable: false,
    inputFocus: false,
    testBadge: false,
    unstable: false,
    committed: false,
    submitted: false,
    confirmed: false,
  };
  let port, browser;
  try {
    if (require('playwright-core/package.json').version !== '1.66.0')
      stop('android-driver-unverified');
    const { chromium } = require('playwright-core');
    flags.driver = true;
    const raw = adb('forward', 'tcp:0', 'localabstract:chrome_devtools_remote');
    const selected = /^(?:tcp:)?(\d{1,5})$/.exec(raw || '')?.[1];
    if (!selected || Number(selected) < 1 || Number(selected) > 65535)
      return null;
    port = selected;
    flags.forward = true;
    const deadline = Date.now() + 35000;
    let attempts = 0;
    while (Date.now() < deadline) {
      if (!browser?.isConnected()) {
        if (browser) flags.disconnected = true;
        if (++attempts > 3) break;
        browser = await connect(chromium, port, flags);
        if (!browser) {
          await sleep(900);
          continue;
        }
      }
      const pages = browser.contexts().flatMap((c) => c.pages());
      flags.pages ||= !!pages.length;
      const candidates = [];
      for (const candidate of pages) {
        if (preflight) {
          const local = await candidate
            .evaluate(
              (u) =>
                location.href === u && document.visibilityState === 'visible',
              probe
            )
            .catch(() => false);
          if (local) candidates.push(candidate);
        } else if (target(candidate)) candidates.push(candidate);
      }
      if (candidates.length > 1) stop('android-tabs-ambiguous');
      const page = candidates[0];
      if (page) {
        flags.target = true;
        try {
          const id = preflight ? null : target(page);
          if (!preflight && !id) continue;
          flags.visible = await page.evaluate(
            () => document.visibilityState === 'visible'
          );
          if (flags.visible && preflight) {
            if (await verifyProbe(page, flags)) return true;
          } else if (flags.visible) {
            flags.focused = await active(page);
            if (flags.focused) {
              await inspect(page, id);
              flags.testBadge = await badge(page);
              if (flags.testBadge && target(page) === id) {
                // From this point onward no fallback or reattachment is safe.
                flags.committed = true;
                console.log('android-test-tab-verified');
                await enter(page, id);
                flags.submitted = true;
                console.log('android-test-tab-submitted');
                await authenticate(page, id);
                flags.confirmed = true;
                console.log('android-test-tab-confirmed');
                return await returned(page);
              }
            }
          }
        } catch (error) {
          if (error instanceof Stop || flags.committed) throw error;
          // Cross-document loads can replace an execution context or frame.
          // Reacquire only before any Checkout interaction.
          flags.unstable = true;
        }
      }
      await sleep(650);
    }
    return null;
  } catch (error) {
    if (error instanceof Stop) throw error;
    if (flags.committed) stop('android-checkout-stopped');
    return null;
  } finally {
    console.log('android-tab-checks', JSON.stringify(flags));
    // A connected browser owns no contexts here. Disconnect the client,
    // leaving the external Chrome tab intact for the app's return check.
    if (browser) await browser.close().catch(() => {});
    if (port && adb('forward', '--remove', 'tcp:' + port) === null)
      stop('android-forward-cleanup-failed');
  }
}

async function preflightAndroidTab() {
  if ((await withAndroidTab(true)) !== true) stop('android-preflight-failed');
  return true;
}
async function runAndroidTab() {
  return withAndroidTab(false);
}
module.exports = { preflightAndroidTab, runAndroidTab };
