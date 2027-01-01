import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type Stripe from 'stripe';
import { chromium, type Browser, type Page } from 'playwright';
import { stripe } from '@/lib/stripe';
import { stripe as regularStripe } from '../../lib/stripe';
import { serverSupabase as db } from '@/lib/api/supabaseServer';
import { createTestUser, type TestUser } from './fixtures';

const origin = 'http://127.0.0.1:3000';
const localDb = 'http://127.0.0.1:57321';
const checkoutOrigin = 'https://checkout.stripe.com';
const marker = 'isolated_ci_v1';
let checkpoint = 'sandbox preflight';
function step(name: string) {
  checkpoint = name;
  process.stdout.write('Trial QA · ' + name + '\n');
}

class SafeFailure extends Error {}

type CheckoutFrame = ReturnType<Page['mainFrame']>;

const loggedChallenges = new WeakSet<Page>();
const cardFields = {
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
  cardChoice:
    '#card-accordion-item-button, [data-testid="payment-method-card"], [data-testid="card-accordion-item-button"], button[value="card"], input[type="radio"][value="card"], label:has(input[value="card"]), [data-testid="payment-method-accordion-item-card"], label[for="payment-method-card"], [role="radio"][data-value="card"]',
  moreMethods: '[data-testid="show-more-payment-methods"]',
  form: 'form, input:not([type="hidden"])',
  email: 'input[type="email"]',
  submit:
    'button.SubmitButton, button[data-testid="hosted-payment-submit-button"], button[data-testid="submit-button"], button[type="submit"]',
  validation:
    '[aria-invalid="true"], [data-testid="payment-error"]:not(:empty)',
  alert: '[role="alert"]:not(:empty)',
  loading: '[aria-busy="true"], [role="progressbar"]',
};
type CheckoutField = keyof typeof cardFields;

function checkoutPage(page: Page) {
  const url = new URL(page.url());
  return (
    url.origin === checkoutOrigin &&
    /\/cs_test_[a-z0-9_]+(?:\/|$)/i.test(url.pathname)
  );
}

// Stripe Checkout can use a hosted form, a Payment Element, or separate
// Stripe Elements iframes. Never target a wallet, identity check or CAPTCHA.
function checkoutFrames(page: Page) {
  return page.frames().filter((frame) => {
    try {
      const { origin } = new URL(frame.url());
      return origin === checkoutOrigin || origin === 'https://js.stripe.com';
    } catch {
      return false;
    }
  });
}

function visibleField(frame: CheckoutFrame, key: CheckoutField) {
  let matches = frame.locator(cardFields[key]);
  if (key === 'submit') {
    // Both Checkout's desktop and compact layouts have an accessible
    // primary action. Never select express payment or alternate wallets.
    const name =
      /^(?:(?:start|begin|try|activate|claim)(?: your| my| a)?(?: 30[- ]day)?(?: free)? trial|try (?:for )?free|subscribe|confirm (?:subscription|setup|payment)|set up(?: payment method)?|pay(?: £0(?:\.00)?)?)(?: now| today| for free)?(?:[.\s]|$)/i;
    const primary = frame.getByRole('button', { name });
    matches = primary.or(matches).filter({
      hasNotText:
        /link|apple pay|google pay|klarna|paypal|sign in|continue with|pay with|verify|log in/i,
    });
  }
  if (key === 'cardChoice' || key === 'moreMethods') {
    const name =
      key === 'cardChoice'
        ? /^(?:(?:pay (?:with|by)|use|add) (?:a )?)?(?:credit (?:or|\/) debit |credit |debit )?card(?: payment)?$/i
        : /^(?:show (?:all |more )?|more |other |additional )payment (?:methods|options)$|^pay another way$/i;
    for (const role of ['button', 'tab', 'radio', 'option'] as const) {
      matches = matches.or(frame.getByRole(role, { name }));
    }
    matches = matches.or(
      frame.locator('label, summary').filter({ hasText: name })
    );
  }
  return matches.filter({ visible: true }).first();
}

async function findField(page: Page, key: CheckoutField) {
  for (const frame of checkoutFrames(page)) {
    const field = visibleField(frame, key);
    if (await field.isVisible().catch(() => false)) return field;
  }
  return null;
}

async function formDiagnostics(page: Page, challenge = false) {
  if (loggedChallenges.has(page)) return;
  if (challenge) loggedChallenges.add(page);
  const flags: Record<string, boolean> = {
    hostedTestPage: checkoutPage(page),
    stripeFrame: checkoutFrames(page).some(
      (frame) => frame !== page.mainFrame()
    ),
    challenge,
  };
  // No page text, field content, URLs, IDs or provider errors in output.
  await Promise.all(
    (Object.keys(cardFields) as CheckoutField[]).map(async (key) => {
      flags[key] = !!(await findField(page, key));
    })
  );
  process.stdout.write('Trial QA · form flags ' + JSON.stringify(flags) + '\n');
}

async function checkChallenge(page: Page) {
  const frames = new Set([page.mainFrame(), ...checkoutFrames(page)]);
  for (const frame of frames) {
    const challenge = frame
      .getByText(
        /verify (?:that )?you(?: are|'re|’re) (?:a )?human|security check|complete the captcha|checking your browser|confirm you are human|verify (?:your identity|it.s you)|enter (?:the )?verification code/i
      )
      .or(
        frame.locator(
          'iframe[title*="challenge" i], iframe[title*="verification" i], iframe[title="reCAPTCHA" i]'
        )
      )
      .filter({ visible: true })
      .first();
    if (await challenge.isVisible().catch(() => false)) {
      await formDiagnostics(page, true);
      throw new SafeFailure(
        'Hosted Checkout requested interactive verification. Stopped before automated completion.'
      );
    }
  }
  if (await findField(page, 'validation')) {
    await formDiagnostics(page);
    throw new SafeFailure(
      'Stripe Checkout displayed a validation message. No submission retried.'
    );
  }
}

async function pickTestField(page: Page, key: CheckoutField, required = false) {
  const deadline = Date.now() + (key === 'number' ? 45_000 : 12_000);
  let pickedCard = false,
    expanded = false;
  do {
    if (!checkoutPage(page))
      throw new SafeFailure('Checkout left the approved test page.');
    const match = await findField(page, key);
    if (match) return match;
    if (!required) return null;
    await checkChallenge(page);
    if (key === 'number' && !pickedCard) {
      const card = await findField(page, 'cardChoice');
      const more =
        !card && !expanded ? await findField(page, 'moreMethods') : null;
      if (card) {
        pickedCard = true;
        const selected =
          (await card.getAttribute('aria-checked', { timeout: 3000 })) ===
            'true' ||
          (await card.getAttribute('aria-expanded', { timeout: 3000 })) ===
            'true';
        if (!selected) await card.click({ timeout: 5000 });
      } else if (more) {
        expanded = true;
        await more.click({ timeout: 5000 });
      }
    }
    await sleep(350);
  } while (Date.now() < deadline);
  throw new SafeFailure(
    key === 'submit'
      ? 'Stripe did not show the subscription confirmation button.'
      : 'Stripe Checkout did not show a required card field.'
  );
}

// The timed banner can appear behind an already-open review dialog.
// Start with an essential-only preference on the test app origin.
function trialBrowserState() {
  return {
    cookies: [],
    origins: [
      {
        origin,
        localStorage: [
          {
            name: 'mintenance_cookie_consent',
            value: JSON.stringify({
              version: '2.0',
              timestamp: new Date().toISOString(),
              preferences: {
                essential: true,
                functional: false,
                marketing: false,
                analytics: false,
              },
            }),
          },
        ],
      },
    ],
  };
}

async function openSettings(browser: Browser, user: TestUser) {
  const updated = await db
    .from('profiles')
    .update({
      verified: true,
      phone_verified: true,
      onboarding_completed: true,
    })
    .eq('id', user.id);
  assert.ifError(updated.error);
  const page = await browser.newPage({
    baseURL: origin,
    locale: 'en-GB',
    storageState: trialBrowserState(),
  });
  page.setDefaultTimeout(60_000);
  page.setDefaultNavigationTimeout(120_000);
  const login = await page.request.post(origin + '/api/test-auth/login', {
    headers: { 'x-e2e-auth-secret': process.env.E2E_AUTH_SECRET! },
    data: { email: user.email, password: user.password },
    timeout: 120_000,
  });
  if (!login.headers()['content-type']?.includes('application/json'))
    throw new SafeFailure(
      'The local sign-in endpoint returned HTML or an access challenge.'
    );
  assert.equal(
    login.status(),
    200,
    'Unable to establish the local test session'
  );
  const skip = page.getByRole('button', { name: 'Skip tour', exact: true });
  await page.addLocatorHandler(skip, () => skip.click());
  await page.goto('/homeowner/subscription', { waitUntil: 'domcontentloaded' });
  return page;
}

type TrialBuyer = Pick<TestUser, 'id' | 'email'>;
type HomeownerTrial = 'landlord' | 'agency';

async function reservation(user: TrialBuyer) {
  const { data, error } = await db
    .from('subscription_trials')
    .select('id,customer_id,session_id,subscription_id,started_at,trial_end')
    .eq('user_id', user.id)
    .maybeSingle();
  assert.ifError(error);
  return data;
}

async function checkFounder(browser: Browser) {
  const founder = await createTestUser({ role: 'homeowner' });
  try {
    const grant = await db.from('early_access_grants').insert({
      user_id: founder.id,
      role: 'homeowner',
      grant_type: 'max_subscription_features',
    });
    assert.ifError(grant.error);
    const page = await openSettings(browser, founder);
    await page
      .getByText(/your founding membership includes agency features at no/i)
      .waitFor();
    assert.equal(
      await page.getByRole('button', { name: /Upgrade to/ }).count(),
      0
    );
    assert.equal(await reservation(founder), null);
    await page.close();
  } finally {
    await founder.cleanup();
  }
}

async function reviewLandlord(page: Page) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.url() === origin + '/api/subscriptions/create' &&
        r.request().method() === 'POST',
      { timeout: 120_000 }
    ),
    page
      .getByRole('button', { name: 'Upgrade to Landlord', exact: true })
      .click(),
  ]);
  if (!response.headers()['content-type']?.includes('application/json'))
    throw new SafeFailure(
      'Checkout creation returned an HTML or access challenge response.'
    );
  assert.equal(response.status(), 200, 'App did not create a trial checkout');
  const result = await response.json();
  assert.ok(/^cs_test_[a-zA-Z0-9_]+$/.test(result.trialSessionId));
  assert.equal(new URL(result.trialCheckoutUrl).origin, checkoutOrigin);
  const review = page.getByRole('alertdialog');
  await review.getByText(/Landlord.*30-day free trial/).waitFor();
  await review.getByText(/automatically charge £24\.99 per month/).waitFor();
  return result.trialSessionId as string;
}

// Use the visible controls on the hosted test Checkout and its Stripe frames.
// Never submit or retry around a validation or interactive verification prompt.
async function fillTestCheckout(page: Page, authenticate: boolean) {
  let current: CheckoutField = 'number';
  const fill = async (key: CheckoutField, value: string, required = false) => {
    current = key;
    let field = await pickTestField(page, key, required);
    if (!field) return;
    if (required) {
      // The first static input may be replaced by a hosted Element as Stripe
      // hydrates. Reacquire the editable field before typing any test value.
      if (key === 'number') await sleep(900);
      const deadline = Date.now() + 20000;
      while (true) {
        await checkChallenge(page);
        const fresh = await findField(page, key);
        if (
          fresh &&
          (await fresh.isEditable({ timeout: 1500 }).catch(() => false))
        ) {
          field = fresh;
          break;
        }
        if (Date.now() >= deadline)
          throw new SafeFailure(
            'The Stripe test input never became editable: ' + key
          );
        await sleep(450);
      }
    }
    await checkChallenge(page);
    if (!checkoutPage(page)) throw new SafeFailure('The test form changed.');
    if (key === 'country') {
      if ((await field.inputValue({ timeout: 8000 })) !== value) {
        await field.selectOption(value, { timeout: 10000 });
      }
      return;
    }
    // The country selection can replace or hide the postcode field. Resolve
    // optional billing controls after Stripe finishes updating the form.
    if (!required && !(await field.isVisible())) return;
    await field.fill(value, { timeout: 10000 });
  };
  try {
    await checkChallenge(page);
    // Stripe's "Authenticate unless set up" card exercises off-session setup.
    // https://docs.stripe.com/testing#regulatory-cards
    for (const [key, value] of [
      ['number', authenticate ? '4000002500003155' : '4242424242424242'],
      ['expiry', '1234'],
      ['cvc', '123'],
    ] as const) {
      await fill(key, value, true);
    }
    await fill('country', 'GB');
    for (const [key, value] of [
      ['name', 'Mintenance Test'],
      ['address', '1 Test Street'],
      ['city', 'Manchester'],
      ['postal', 'M1 1AE'],
    ] as const) {
      await fill(key, value);
    }
    await checkChallenge(page);
  } catch (error) {
    await formDiagnostics(page);
    if (error instanceof SafeFailure) throw error;
    const reason = error instanceof Error ? error.message : '';
    step(
      'form input diagnostics ' +
        JSON.stringify({
          key: current,
          readonly: /not editable|not enabled|readonly/i.test(reason),
          replaced: /detached|destroyed|disconnected/i.test(reason),
          obscured: /intercepts pointer|not visible/i.test(reason),
          missing: /waiting for locator/i.test(reason),
        })
    );
    throw new SafeFailure(
      'Stripe test field unavailable: ' +
        current +
        (error instanceof Error && error.name === 'TimeoutError'
          ? ' (timeout).'
          : ' (input).')
    );
  }
}

async function signedCompletion(
  page: Page,
  user: TrialBuyer,
  sessionId: string,
  plan: HomeownerTrial
) {
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  assert.equal(session.livemode, false);
  assert.equal(session.status, 'complete');
  assert.equal(session.amount_total, 0);
  assert.equal(session.payment_method_collection, 'always');
  assert.equal(session.metadata?.userId, user.id);
  assert.equal(session.metadata?.mintenance_target, marker);
  assert.ok(typeof session.subscription === 'string');
  const sub = await stripe.subscriptions.retrieve(session.subscription, {
    expand: ['latest_invoice'],
  });
  assert.equal(sub.livemode, false);
  assert.equal(sub.metadata.mintenance_target, marker);
  assert.equal(sub.customer, session.customer);
  assert.equal(sub.metadata.userId, user.id);
  assert.equal(sub.metadata.planType, plan);
  assert.equal(sub.metadata.dbSubscriptionId, session.client_reference_id);
  assert.equal(sub.status, 'trialing');
  if (!sub.default_payment_method && !sub.default_source) {
    assert.ok(typeof session.customer === 'string');
    const customer = await stripe.customers.retrieve(session.customer);
    assert.ok(!customer.deleted && !customer.livemode);
    assert.ok(
      customer.invoice_settings.default_payment_method ||
        customer.default_source,
      'No saved renewal method'
    );
  }
  assert.ok(sub.trial_end && sub.trial_start);
  assert.equal(sub.trial_end - sub.trial_start, 30 * 86_400);
  assert.equal(
    sub.items.data[0].price.unit_amount,
    plan === 'agency' ? 4999 : 2499
  );
  assert.equal(sub.items.data[0].price.currency, 'gbp');
  assert.equal(sub.items.data[0].price.recurring?.interval, 'month');
  assert.ok(sub.latest_invoice && typeof sub.latest_invoice !== 'string');
  assert.equal(sub.latest_invoice.amount_due, 0);
  assert.equal(sub.latest_invoice.amount_paid, 0);

  await deliver(page, 'checkout.session.completed', session);
  const row = await reservation(user);
  assert.equal(row?.subscription_id, sub.id);
  assert.equal(Date.parse(row?.trial_end), sub.trial_end * 1000);
  const local = await db
    .from('homeowner_subscriptions')
    .select('status,plan_type')
    .eq('homeowner_id', user.id)
    .single();
  assert.ifError(local.error);
  assert.equal(local.data?.status, 'trial');
  assert.equal(local.data?.plan_type, plan);
  return sub;
}

// Signed local deliveries use the objects Stripe returned. Replaying each
// event must not apply a second change. No public destination is required.
async function deliver(
  page: Page,
  type: string,
  object: Stripe.Checkout.Session | Stripe.Subscription | Stripe.Invoice
) {
  assert.equal(object.livemode, false);
  const payload = JSON.stringify({
    id: 'evt_trial_' + randomUUID(),
    object: 'event',
    type,
    created: Math.floor(Date.now() / 1000),
    livemode: false,
    data: { object },
  });
  const signature = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: process.env.STRIPE_WEBHOOK_SECRET!,
  });
  for (let i = 0; i < 2; i++) {
    const response = await page.request.post(origin + '/api/webhooks/stripe', {
      data: payload,
      headers: {
        'content-type': 'application/json',
        'stripe-signature': signature,
      },
      timeout: 120_000,
      maxRedirects: 0,
    });
    assert.equal(
      response.status(),
      200,
      'The signed Checkout webhook must be acknowledged'
    );
    const ack = await response.json();
    assert.equal(ack.received, true);
    assert.equal(!!ack.duplicate, i === 1, 'Only the replay is a duplicate');
  }
}

async function exerciseCheckout(browser: Browser, user: TestUser) {
  step('review Landlord twice and verify a single open session');
  const page = await openSettings(browser, user);
  const sessionId = await reviewLandlord(page);
  await page.getByRole('button', { name: 'Go back', exact: true }).click();
  const row = await reservation(user);
  assert.equal(row?.session_id, sessionId);
  assert.equal(row?.subscription_id, null);
  assert.equal(row?.started_at, null);
  assert.equal(
    await reviewLandlord(page),
    sessionId,
    'Review retry must reuse an open checkout'
  );
  const checkout = await stripe.checkout.sessions.retrieve(sessionId);
  assert.equal(checkout.livemode, false);
  assert.equal(checkout.status, 'open');
  assert.equal(checkout.mode, 'subscription');
  assert.equal(checkout.client_reference_id, row?.id);
  assert.equal(checkout.customer, row?.customer_id);
  assert.equal(checkout.metadata?.userId, user.id);
  assert.equal(checkout.payment_method_collection, 'always');
  assert.equal(checkout.metadata?.mintenance_target, marker);
  assert.ok(checkout.url && new URL(checkout.url).origin === checkoutOrigin);

  step('open Stripe test Checkout');
  await page
    .getByRole('button', { name: /Continue to Stripe.*£0 today/ })
    .click();
  return completeHostedTrial(page, user, sessionId);
}

async function completeHostedTrial(
  page: Page,
  user: TrialBuyer,
  sessionId: string
) {
  const plan = 'landlord';
  // Delay only the return navigation until the webhook has independently
  // activated the local plan, then let the real authenticated page load.
  let webhookError: unknown;
  let subscription: Stripe.Subscription | undefined;
  await page.route(
    origin + '/subscription/trial-return?*',
    async (route) => {
      try {
        const target = new URL(route.request().url());
        assert.equal(target.searchParams.get('session_id'), sessionId);
        step(
          'verify the zero invoice and signed checkout webhook before browser return'
        );
        subscription = await signedCompletion(page, user, sessionId, plan);
      } catch (error) {
        webhookError = error;
      } finally {
        await route.continue();
      }
    },
    { times: 1 }
  );
  await submitHostedTrial(page, sessionId, plan);
  step('wait for the authenticated return from Stripe');
  await page
    .waitForURL(
      (url) =>
        url.origin === origin && url.pathname === '/subscription/trial-return',
      { timeout: 90_000, waitUntil: 'domcontentloaded' }
    )
    .catch(async () => {
      await checkChallenge(page);
      await formDiagnostics(page);
      const state = await stripe.checkout.sessions.retrieve(sessionId);
      if (
        state.livemode === false &&
        state.status === 'complete' &&
        !subscription
      ) {
        step(
          'Stripe completed without a return · verify the signed event independently'
        );
        await signedCompletion(page, user, sessionId, plan);
        throw new SafeFailure(
          'Checkout completed and the local webhook passed, but the browser return did not load.'
        );
      }
      throw new SafeFailure(
        'Checkout did not return to the isolated app. Check the hosted form, any verification prompt and the sandbox return URL.'
      );
    });
  if (webhookError) throw webhookError;
  assert.ok(
    subscription,
    'Stripe must return through the signed callback check'
  );
  step('verify the authenticated return and active trial in settings');
  await page
    .getByRole('heading', { name: 'Your trial is active', exact: true })
    .waitFor();
  await page.getByRole('link', { name: 'Manage subscription' }).click();
  await page.getByText(/Your free trial ends/).waitFor();
  return { page, subscription };
}

async function submitHostedTrial(
  page: Page,
  sessionId: string,
  plan: HomeownerTrial,
  authenticate = false
) {
  await page.waitForURL(
    (url) =>
      url.origin === checkoutOrigin &&
      url.pathname.split('/').includes(sessionId),
    { waitUntil: 'domcontentloaded' }
  );
  step('enter the Stripe test payment method');
  await fillTestCheckout(page, authenticate);
  assert.equal(new URL(page.url()).origin, checkoutOrigin);
  await checkChallenge(page);
  step('locate the visible Stripe test subscription confirmation');
  if (!checkoutPage(page))
    throw new SafeFailure('The test page changed before confirmation');
  const submit = await pickTestField(page, 'submit', true).catch(
    async (err) => {
      await formDiagnostics(page);
      throw err;
    }
  );
  if (!submit)
    throw new SafeFailure('No subscription confirmation button was visible.');
  await checkChallenge(page);
  step('submit the hosted test checkout');
  try {
    if (plan === 'agency') {
      // Compact Checkout may have an overlay. Use keyboard activation on
      // the actual enabled submit button, never a forced or scripted click.
      const deadline = Date.now() + 15_000;
      while (!(await submit.isEnabled({ timeout: 2000 }))) {
        await checkChallenge(page);
        if (Date.now() >= deadline)
          throw new SafeFailure('Stripe test confirmation remains disabled.');
        await sleep(250);
      }
      await submit.focus({ timeout: 5000 });
      await checkChallenge(page);
      if (
        !checkoutPage(page) ||
        !(await submit.isVisible()) ||
        !(await submit.isEnabled({ timeout: 2000 })) ||
        !(await submit.evaluate((el) =>
          el.matches('button:focus, input[type="submit"]:focus')
        ))
      )
        throw new SafeFailure(
          'Stripe test confirmation is not ready for keyboard input.'
        );
      await submit.press('Enter', { noWaitAfter: true, timeout: 15000 });
    } else {
      await submit.click({ noWaitAfter: true, timeout: 15000 });
    }
  } catch (error) {
    if (error instanceof SafeFailure) throw error;
    await checkChallenge(page);
    await formDiagnostics(page);
    const disabled = await submit
      .isDisabled({ timeout: 2000 })
      .catch(() => false);
    throw new SafeFailure(
      disabled
        ? 'Stripe test confirmation remains disabled.'
        : 'The test confirmation was not clickable.'
    );
  }
}

async function cancelTrial(page: Page, subscriptionId: string) {
  await page.getByRole('button', { name: 'Cancel trial renewal' }).click();
  await page
    .getByText(/Renewal cancelled.*without a subscription charge/)
    .waitFor();
  const cancelled = await stripe.subscriptions.retrieve(subscriptionId);
  assert.equal(cancelled.cancel_at_period_end, true);
  assert.equal(cancelled.status, 'trialing');
}

// Exercise the normal app session and the native create payload. Only the
// disposable local stack is used for admission, signup and account checks.
async function localJson(page: Page, path: string, data?: object) {
  const url = new URL(path, origin);
  assert.equal(url.origin, origin);
  const options = { maxRedirects: 0, timeout: 120_000 };
  const checkHttp = (code: number) => {
    if (code !== 200) {
      const route = /^\/api\/(?:auth|subscriptions)\/[a-z\/-]+$/.test(path)
        ? path
        : 'local app';
      throw new SafeFailure(route + ' HTTP ' + code);
    }
  };
  if (!data) {
    const response = await page.request.get(url.href, options);
    checkHttp(response.status());
    return response.json();
  }
  const token = await page.request.get(origin + '/api/csrf', options);
  assert.equal(token.status(), 200);
  const csrf = (await token.json()).token;
  assert.ok(typeof csrf === 'string' && csrf.length > 0);
  const response = await page.request.post(url.href, {
    ...options,
    headers: { origin, 'x-csrf-token': csrf },
    data,
  });
  checkHttp(response.status());
  return response.json();
}

async function registerAgencyBuyer(
  page: Page,
  email: string,
  password: string
) {
  step('load UK mobile homeowner registration');
  const landing = await page.goto('/register?role=homeowner', {
    waitUntil: 'domcontentloaded',
  });
  if (!landing?.ok())
    throw new SafeFailure('Registration page HTTP ' + (landing?.status() ?? 0));
  assert.equal(new URL(page.url()).origin, origin);
  step('reserve the disposable browser signup invitation');
  const admission = await db.rpc('issue_registration_admission', {
    p_email: email,
    p_purpose: 'browser_fixture',
  });
  if (admission.error)
    throw new SafeFailure(
      'Browser admission HTTP ' +
        admission.status +
        (admission.error.code === '42501'
          ? ' (denied)'
          : admission.error.code === 'PGRST202'
            ? ' (missing RPC)'
            : ' (database error)')
    );
  assert.ok(admission.data);
  step('wait for registration hydration and CSRF');
  const form = page
    .locator('form')
    .filter({ has: page.locator('input[name="firstName"]') });
  const submit = form.locator('button[type="submit"]:enabled');
  await submit.waitFor({ timeout: 30_000 });
  for (const [field, value] of [
    ['firstName', 'Test'],
    ['lastName', 'Agency'],
    ['email', email],
    ['phone', '+447700900123'],
    ['password', password],
    ['confirmPassword', password],
  ] as const) {
    step('fill registration field ' + field);
    await form
      .locator('input[name="' + field + '"]:visible')
      .fill(value, { timeout: 10_000 });
  }
  step('accept test signup terms');
  await form.locator('input[name="acceptTerms"]').check({ timeout: 10_000 });
  step('submit the mobile registration form');
  const [signup] = await Promise.all([
    Promise.race([
      page.waitForResponse(
        (r) =>
          r.url() === origin + '/api/auth/register' &&
          r.request().method() === 'POST',
        { timeout: 90_000 }
      ),
      form
        .locator('[aria-invalid="true"]')
        .first()
        .waitFor({ timeout: 90_000 })
        .then(() => {
          throw new SafeFailure(
            'Registration rejected by local form validation.'
          );
        }),
    ]),
    submit.click({ timeout: 15_000 }),
  ]);
  const status = signup.status();
  if (status !== 201) {
    const body = await signup.json().catch(() => null);
    const message = String(
      body?.error?.message ?? body?.error ?? body?.message ?? ''
    );
    const category =
      status === 429
        ? 'rate limit'
        : /csrf|security token/i.test(message)
          ? 'CSRF'
          : /password protection/i.test(message)
            ? 'password write policy or ticket'
            : /password security/i.test(message)
              ? 'password breach lookup'
              : /password|breach/i.test(message)
                ? 'password validation'
                : /validation/i.test(message)
                  ? 'request validation'
                  : /invite|invitation/i.test(message)
                    ? 'registration admission'
                    : /smtp|email|confirmation/i.test(message)
                      ? 'email or confirmation'
                      : status === 503
                        ? 'service unavailable'
                        : body
                          ? 'auth or server response'
                          : 'non-JSON response';
    throw new SafeFailure(
      'Registration HTTP ' + status + ' (' + category + ').'
    );
  }
  step('verify registration HTTP 201 and the unconfirmed Auth record');
  const { user, requiresEmailVerification } = await signup.json();
  assert.ok(user?.id);
  assert.equal(user.email, email);
  assert.equal(user.role, 'homeowner');
  const auth = await db.auth.admin.getUserById(user.id);
  assert.ifError(auth.error);
  assert.equal(auth.data.user?.email, email);
  assert.equal(requiresEmailVerification, true);
  assert.ok(!auth.data.user?.email_confirmed_at);
  return { id: user.id as string, email };
}

async function confirmLocalSignup(page: Page, user: TrialBuyer) {
  step('verify the email gate and follow the local confirmation link');
  const anonymous = await page.request.get(origin + '/api/auth/session', {
    maxRedirects: 0,
  });
  assert.equal(anonymous.status(), 401);
  const inbox = 'http://127.0.0.1:15724/api/v1';
  const read = (path: string) =>
    fetch(inbox + path, {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  // Supabase CLI versions ship either Mailpit or Inbucket. Never print
  // the message, action URL or the fragment containing Auth tokens.
  let html = '';
  for (let attempt = 0; attempt < 30 && !html; attempt++) {
    const listing = await read('/messages');
    if (listing.ok && listing.headers.get('content-type')?.includes('json')) {
      const { messages } = await listing.json();
      const message = messages.find((m: { To: { Address: string }[] }) =>
        m.To.some((to) => to.Address === user.email)
      );
      if (message) {
        const detail = await read('/message/' + encodeURIComponent(message.ID));
        assert.ok(detail.ok);
        html = (await detail.json()).HTML;
      }
    } else {
      const path = '/mailbox/' + encodeURIComponent(user.email.split('@')[0]);
      const list = await read(path);
      assert.ok(list.ok);
      const [message] = await list.json();
      if (message) {
        const detail = await read(path + '/' + encodeURIComponent(message.id));
        assert.ok(detail.ok);
        const mail = await detail.json();
        assert.ok(
          mail.to.some((address: string) => address.includes(user.email))
        );
        html = mail.body.html;
      }
    }
    if (!html) await sleep(500);
  }
  const href = html.match(/href=["']([^"']+)["']/i)?.[1];
  assert.ok(href, 'No local signup email with a verification URL');
  const action = new URL(href.replace(/&amp;/g, '&'));
  assert.ok([localDb, 'http://localhost:57321'].includes(action.origin));
  assert.equal(action.pathname, '/auth/v1/verify');
  assert.equal(action.searchParams.get('type'), 'signup');
  assert.equal(
    action.searchParams.get('redirect_to'),
    origin + '/auth/callback'
  );
  assert.ok(action.searchParams.get('token'));
  const verification = await fetch(localDb + action.pathname + action.search, {
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  assert.ok([302, 303, 307].includes(verification.status));
  const destination = new URL(verification.headers.get('location') ?? '');
  assert.equal(destination.origin, origin);
  assert.equal(destination.pathname, '/auth/callback');
  assert.ok(!destination.searchParams.has('error'));
  const auth = await db.auth.admin.getUserById(user.id);
  assert.ifError(auth.error);
  assert.equal(auth.data.user?.email, user.email);
  assert.ok(auth.data.user?.email_confirmed_at);
  // Next dev can canonicalise the numeric loopback address to localhost.
  // Inspect the actual redirect, then stay on the test cookie origin for
  // login. Never forward the confirmation URL, its fragment or any tokens.
  step('verify callback redirect is confined to local login');
  const callback = await page.request.get(origin + '/auth/callback', {
    maxRedirects: 0,
    timeout: 30_000,
  });
  assert.ok([302, 303, 307].includes(callback.status()));
  const login = new URL(callback.headers().location, origin);
  assert.ok([origin, 'http://localhost:3000'].includes(login.origin));
  assert.equal(login.pathname, '/login');
  assert.ok(!login.username && !login.password && !login.search && !login.hash);
  assert.equal(
    (
      await page.request.get(origin + '/api/auth/session', {
        maxRedirects: 0,
      })
    ).status(),
    401
  );
  const landing = await page.goto(origin + login.pathname, {
    waitUntil: 'domcontentloaded',
  });
  assert.ok(landing?.ok());
  assert.equal(new URL(page.url()).pathname, '/login');
}

async function agencyCustomer(user: TrialBuyer, id: string) {
  const customer = await stripe.customers.retrieve(id);
  assert.ok(!customer.deleted && !customer.livemode);
  assert.equal(customer.metadata.mintenance_target, marker);
  assert.equal(customer.metadata.userId, user.id);
  assert.equal(customer.metadata.userRole, 'homeowner');
  assert.equal(customer.email, user.email);
  assert.ok(!customer.test_clock);
  return customer;
}

// Unlike the clock fixtures, this customer is created by the app. A failed
// assertion after submission must never leave an automatic renewal running.
async function removeAgencyFixture(user: TrialBuyer) {
  const auth = await db.auth.admin.getUserById(user.id);
  assert.ifError(auth.error);
  assert.equal(auth.data.user?.email, user.email);
  const profile = await db
    .from('profiles')
    .select('stripe_customer_id')
    .eq('id', user.id)
    .eq('email', user.email)
    .single();
  assert.ifError(profile.error);
  const customerId = profile.data?.stripe_customer_id;
  if (customerId) {
    const customer = await agencyCustomer(user, customerId);
    const row = await reservation(user);
    if (row?.session_id) {
      const session = await stripe.checkout.sessions.retrieve(row.session_id);
      assert.equal(session.livemode, false);
      assert.equal(session.customer, customer.id);
      assert.equal(session.client_reference_id, row.id);
      assert.equal(session.metadata?.userId, user.id);
      assert.equal(session.metadata?.mintenance_target, marker);
      if (session.status === 'open')
        await stripe.checkout.sessions.expire(session.id);
    }
    const subs = await stripe.subscriptions.list({
      customer: customer.id,
      status: 'all',
      limit: 100,
    });
    assert.equal(subs.has_more, false);
    for (const sub of subs.data) {
      assert.equal(sub.livemode, false);
      assert.equal(sub.customer, customer.id);
      assert.equal(sub.metadata.mintenance_target, marker);
      assert.equal(sub.metadata.userId, user.id);
      assert.equal(sub.metadata.homeownerId, user.id);
      assert.equal(sub.metadata.planType, 'agency');
      assert.ok(row?.id && sub.metadata.dbSubscriptionId === row.id);
    }
    for (const sub of subs.data) {
      if (sub.status === 'canceled' || sub.status === 'incomplete_expired')
        continue;
      const stopped = await stripe.subscriptions.cancel(sub.id, {
        invoice_now: false,
        prorate: false,
      });
      assert.equal(stopped.status, 'canceled');
    }
    const removed = await stripe.customers.del(customer.id);
    assert.equal(removed.deleted, true);
  }
  const removed = await db
    .from('profiles')
    .delete()
    .eq('id', user.id)
    .eq('email', user.email);
  assert.ifError(removed.error);
  const deleted = await db.auth.admin.deleteUser(user.id);
  if (deleted.error?.code !== 'user_not_found') assert.ifError(deleted.error);
}

const mobileOptions = {
  baseURL: origin,
  locale: 'en-GB',
  timezoneId: 'Europe/London',
  isMobile: true,
  hasTouch: true,
  viewport: { width: 390, height: 844 },
};

// Only the Stripe sandbox 3DS simulator presents both of these choices.
// Never interact with an issuer, Link, CAPTCHA, OTP or identity prompt.
async function simulated3DS(
  page: Page,
  sessionId: string,
  outcome: 'fail' | 'complete'
) {
  step('wait for Stripe test 3D Secure · ' + outcome);
  const deadline = Date.now() + 40_000;
  const simulatorOrigins = new Set([
    'https://hooks.stripe.com',
    'https://js.stripe.com',
    checkoutOrigin,
  ]);
  // The issuer simulator may be in a separate Stripe test frame. Only
  // accept HTTPS on a Stripe-owned authentication sandbox, never an issuer
  // domain. The test Checkout session and both simulator controls must
  // still be present immediately before any interaction.
  const simulatorOrigin = (url: URL) =>
    simulatorOrigins.has(url.origin) ||
    (url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^(?:[a-z0-9-]+\.)+stripe\.(?:com|network)$/.test(url.hostname) &&
      /sandbox|test|simulator/.test(url.hostname) &&
      /3ds|3d[-_]?secure|acs|auth/.test(url.hostname));
  // Never log a provider URL, iframe contents or form values.
  const flags = {
    hooks: false,
    otherStripe: false,
    otherPaymentHost: false,
    other3DSHost: false,
    otherStripePair: false,
    sandboxPair: false,
    sandboxLabel: false,
    threeDsLabel: false,
    pair: false,
    passiveFrame: false,
    nestedFrame: false,
    hiddenAncestor: false,
    offscreenAncestor: false,
    offscreenFrame: false,
    inViewFrame: false,
    unstableFrame: false,
    captcha: false,
    waitedForFrame: false,
    otp: false,
    verification: false,
    complete: false,
    fail: false,
  };
  const report = () =>
    process.stdout.write(
      'Trial QA · 3DS flags ' + JSON.stringify(flags) + '\n'
    );
  const simulatorControls = (frame: CheckoutFrame) => ({
    complete: frame
      .getByRole('button', { name: /^Complete authentication$/i })
      .or(frame.getByRole('link', { name: /^Complete authentication$/i }))
      .or(frame.locator('#test-source-authorize-3ds'))
      .filter({ visible: true }),
    fail: frame
      .getByRole('button', { name: /^Fail authentication$/i })
      .or(frame.getByRole('link', { name: /^Fail authentication$/i }))
      .or(frame.locator('#test-source-fail-3ds'))
      .filter({ visible: true }),
  });
  // An iframe may render a full-size child inside a non-rendered outer
  // document. Inspect only the embedding elements, never challenge content.
  const geometry = (element: Element) => {
    const box = element.getBoundingClientRect();
    const offscreen =
      box.bottom <= 0 ||
      box.right <= 0 ||
      box.top >= window.innerHeight ||
      box.left >= window.innerWidth;
    let hidden =
      element.clientWidth <= 1 ||
      element.clientHeight <= 1 ||
      box.width <= 1 ||
      box.height <= 1;
    for (let node: Element | null = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (
        style.opacity === '0' ||
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse'
      )
        hidden = true;
    }
    return { hidden, offscreen };
  };
  const inspectEmbeddings = async (frame: CheckoutFrame) => {
    const candidates = await frame
      .locator('iframe[title*="captcha" i], iframe[src*="captcha" i]')
      .elementHandles();
    if (!candidates.length) return;
    try {
      let hiddenParent = false;
      let outsideParent = false;
      for (
        let owner: CheckoutFrame | null = frame;
        owner && owner !== page.mainFrame();
        owner = owner.parentFrame()
      ) {
        flags.nestedFrame = true;
        const embedding = await owner.frameElement();
        try {
          const box = await embedding.evaluate(geometry);
          hiddenParent ||= box.hidden;
          outsideParent ||= box.offscreen;
        } finally {
          await embedding.dispose();
        }
      }
      flags.hiddenAncestor ||= hiddenParent;
      flags.offscreenAncestor ||= outsideParent;
      for (const candidate of candidates) {
        const box = await candidate.evaluate(geometry);
        flags.offscreenFrame ||= box.offscreen;
        if (hiddenParent || box.hidden) {
          flags.passiveFrame = true;
          continue;
        }
        // Off-screen alone doesn't exclude a real prompt in a scrollable UI.
        flags.inViewFrame ||= !box.offscreen && !outsideParent;
        flags.captcha = true;
      }
    } finally {
      await Promise.all(candidates.map((candidate) => candidate.dispose()));
    }
  };
  const inspectCheckout = async () => {
    if (
      !checkoutPage(page) ||
      !new URL(page.url()).pathname.split('/').includes(sessionId)
    )
      throw new SafeFailure(
        'The test checkout changed before card authentication.'
      );
    flags.captcha = false;
    const frames: CheckoutFrame[] = [];
    for (const frame of page.frames()) {
      if (!URL.canParse(frame.url())) continue;
      const url = new URL(frame.url());
      const trusted = simulatorOrigin(url);
      // Other Stripe hosts are diagnostic only. Never expand the click allowlist.
      if (
        !trusted &&
        (url.protocol !== 'https:' ||
          !/\.stripe\.(?:com|network)$/.test(url.hostname))
      )
        continue;
      flags.hooks ||= url.origin === 'https://hooks.stripe.com';
      flags.otherStripe ||= !trusted;
      flags.otherPaymentHost ||=
        !trusted && /pay|checkout|elements/.test(url.hostname);
      flags.other3DSHost ||=
        !trusted && /3ds|3d[-_]?secure|acs|auth/.test(url.hostname);
      const captchaHost = /captcha/i.test(url.hostname + url.pathname);
      if (frame !== page.mainFrame() && !captchaHost) {
        const controls = simulatorControls(frame);
        const complete = await controls.complete.isVisible().catch(() => false);
        const fail = await controls.fail.isVisible().catch(() => false);
        flags.complete ||= complete;
        flags.fail ||= fail;
        flags.pair ||= trusted && complete && fail;
        flags.otherStripePair ||= !trusted && complete && fail;
        if (complete && fail) {
          flags.sandboxPair ||= trusted && !simulatorOrigins.has(url.origin);
          flags.sandboxLabel ||= /sandbox|test|simulator/.test(url.hostname);
          flags.threeDsLabel ||= /^3ds2?[.-]/.test(url.hostname);
        }
      }
      if (trusted && !captchaHost) frames.push(frame);
      try {
        await inspectEmbeddings(frame);
      } catch {
        // A replaced outer document invalidates this entire inspection.
        flags.unstableFrame = true;
        return null;
      }
      if (captchaHost) continue;
      flags.otp ||= await frame
        .locator('input[autocomplete~="one-time-code"]')
        .filter({ visible: true })
        .first()
        .isVisible();
      flags.verification ||= await frame
        .getByText(
          /verify (?:that )?you(?: are|'re|’re) (?:a )?human|security check|complete the captcha|checking your browser|confirm you are human|verify (?:your identity|it.s you)|enter (?:the )?verification code/i
        )
        .filter({ visible: true })
        .first()
        .isVisible();
      if (flags.otp || flags.verification) {
        report();
        throw new SafeFailure(
          'Interactive verification requested. No authentication action taken.'
        );
      }
    }
    if (flags.captcha) {
      if (!flags.waitedForFrame) {
        flags.waitedForFrame = true;
        step('verification frame visible · wait without interacting');
        report();
      }
      return null;
    }
    return frames;
  };
  do {
    const frames = await inspectCheckout();
    if (!frames) {
      await sleep(500);
      continue;
    }
    for (const frame of frames) {
      if (
        frame === page.mainFrame() ||
        !URL.canParse(frame.url()) ||
        !simulatorOrigin(new URL(frame.url()))
      )
        continue;
      const { complete, fail } = simulatorControls(frame);
      const hasComplete = await complete.isVisible().catch(() => false);
      const hasFail = await fail.isVisible().catch(() => false);
      flags.complete ||= hasComplete;
      flags.fail ||= hasFail;
      if (!hasComplete || !hasFail) continue;
      const button = outcome === 'complete' ? complete : fail;
      // Recheck the whole Checkout after the controls settle. Do not touch
      // the form or simulator while a verification frame is on screen.
      await sleep(350);
      const current = await inspectCheckout();
      if (!current?.includes(frame)) break;
      report();
      if (
        !(await complete.isVisible()) ||
        !(await fail.isVisible()) ||
        !(await button.isEnabled({ timeout: 2000 })) ||
        !simulatorOrigin(new URL(frame.url())) ||
        !checkoutPage(page) ||
        !new URL(page.url()).pathname.split('/').includes(sessionId)
      )
        throw new SafeFailure(
          'The Stripe sandbox authentication controls changed.'
        );
      // On a touch viewport an embedded challenge can resize between the
      // provider's layout pass and a coordinate click. Use the actual focused
      // simulator control and require the challenge to leave the screen.
      await button.focus({ timeout: 5000 });
      if (
        !(await button.evaluate((node) =>
          node.matches(
            'button:focus,a:focus,input[type="submit"]:focus,input[type="button"]:focus'
          )
        )) ||
        !simulatorOrigin(new URL(frame.url())) ||
        !checkoutPage(page) ||
        !new URL(page.url()).pathname.split('/').includes(sessionId)
      )
        throw new SafeFailure(
          'The Stripe sandbox choice did not receive focus.'
        );
      await button.press('Enter', { timeout: 10000, noWaitAfter: true });
      const completedBy = Date.now() + 25000;
      while (
        !frame.isDetached() &&
        (await button.isVisible().catch(() => false))
      ) {
        if (Date.now() > completedBy)
          throw new SafeFailure(
            'The Stripe simulator did not dismiss the chosen test challenge.'
          );
        await sleep(350);
      }
      step('Stripe sandbox challenge dismissed · ' + outcome);
      return;
    }
    await sleep(350);
  } while (Date.now() < deadline);
  report();
  if (flags.captcha)
    throw new SafeFailure(
      'Stripe verification remained on screen. No authentication action taken.'
    );
  await checkChallenge(page);
  await formDiagnostics(page);
  throw new SafeFailure('Stripe did not show both sandbox 3D Secure controls.');
}

async function verifyAgencyAuthentication(
  customer: string,
  expected: 'failed' | 'authenticated',
  paymentMethod?: string,
  checkoutPageAfterRejection?: Page
) {
  // Checkout in subscription mode need not expose session.setup_intent.
  // Scope every lookup to this new, ownership-checked QA customer.
  const deadline = Date.now() + 48_000;
  const flags = {
    intent: false,
    expandedAttempt: false,
    intentRequiresAction: false,
    requiresPaymentMethod: false,
    abandoned: false,
    needsAction: false,
    needsConfirmation: false,
    intentError: false,
    cardRejectedOnPage: false,
    threeDSResult: false,
    failed: false,
    setupFailure: false,
    succeeded: false,
    sameCard: false,
    challenge: false,
    authenticated: false,
  };
  const report = () =>
    process.stdout.write(
      'Trial QA · setup flags ' + JSON.stringify(flags) + '\n'
    );
  do {
    if (
      expected === 'failed' &&
      checkoutPageAfterRejection &&
      checkoutPage(checkoutPageAfterRejection)
    ) {
      // Some Checkouts report an unsuccessful bank challenge in the form
      // before closing out the underlying attempt. Only accept explicit
      // rejection text on Stripe's original Checkout, never the simulator.
      flags.cardRejectedOnPage ||= await checkoutPageAfterRejection
        .getByText(
          /(?:unable to|couldn.t|could not|failed to|unable to successfully) (?:verify|authenticate)(?: your| the)? (?:card|payment)|(?:verification|authentication) (?:has )?failed|your card was declined|card (?:was not|wasn.t) authenticated|did not authenticate/i
        )
        .filter({ visible: true })
        .first()
        .isVisible()
        .catch(() => false);
    }
    const intents = await stripe.setupIntents.list({
      customer,
      limit: 10,
      expand: ['data.latest_attempt'],
    });
    for (const intent of intents.data) {
      assert.equal(intent.livemode, false);
      assert.equal(intent.customer, customer);
      flags.intent = true;
      flags.succeeded ||= intent.status === 'succeeded';
      flags.intentRequiresAction ||= intent.status === 'requires_action';
      flags.requiresPaymentMethod ||=
        intent.status === 'requires_payment_method';
      flags.intentError ||=
        intent.last_setup_error?.code === 'setup_intent_authentication_failure';
      flags.sameCard ||=
        !!paymentMethod && intent.payment_method === paymentMethod;
      const currentAttempt = intent.latest_attempt;
      if (!currentAttempt || typeof currentAttempt === 'string') continue;
      // Query the SetupAttempts resource as well. A previous attempt can
      // have a final result while Checkout has already created a new one.
      const attempts = await stripe.setupAttempts.list({
        setup_intent: intent.id,
        limit: 10,
      });
      for (const attempt of [...attempts.data, currentAttempt]) {
        flags.expandedAttempt = true;
        assert.equal(attempt.livemode, false);
        assert.equal(attempt.setup_intent, intent.id);
        const authentication =
          attempt.payment_method_details.card?.three_d_secure;
        flags.failed ||= attempt.status === 'failed';
        flags.abandoned ||= attempt.status === 'abandoned';
        flags.needsAction ||= attempt.status === 'requires_action';
        flags.needsConfirmation ||= attempt.status === 'requires_confirmation';
        flags.threeDSResult ||= !!authentication?.result;
        flags.setupFailure ||=
          authentication?.result === 'failed' ||
          attempt.setup_error?.code === 'setup_intent_authentication_failure';
        flags.challenge ||= authentication?.authentication_flow === 'challenge';
        flags.authenticated ||= authentication?.result === 'authenticated';
        if (expected === 'failed') {
          assert.notEqual(intent.status, 'succeeded');
          assert.notEqual(attempt.status, 'succeeded');
          if (
            (attempt.status === 'failed' || attempt.status === 'abandoned') &&
            (authentication?.result === 'failed' ||
              intent.last_setup_error?.code ===
                'setup_intent_authentication_failure' ||
              attempt.setup_error?.code ===
                'setup_intent_authentication_failure')
          ) {
            report();
            return;
          }
          if (
            flags.cardRejectedOnPage &&
            (intent.status === 'requires_payment_method' ||
              intent.status === 'requires_action') &&
            (attempt.status === 'failed' ||
              attempt.status === 'abandoned' ||
              attempt.status === 'requires_action') &&
            authentication?.result !== 'authenticated'
          ) {
            report();
            step(
              'Stripe Checkout showed an explicit rejection and Stripe has no successful setup'
            );
            return;
          }
        } else if (
          intent.status === 'succeeded' &&
          attempt.id === currentAttempt.id &&
          intent.payment_method === paymentMethod
        ) {
          report();
          assert.ok(paymentMethod);
          assert.equal(attempt.payment_method, paymentMethod);
          assert.equal(attempt.status, 'succeeded');
          assert.equal(authentication?.authentication_flow, 'challenge');
          assert.equal(authentication?.result, 'authenticated');
          return;
        }
      }
    }
    await sleep(1250);
  } while (Date.now() < deadline);
  report();
  throw new SafeFailure(
    'Stripe did not confirm the expected ' +
      expected +
      ' 3D Secure setup attempt.'
  );
}

async function agencyCheckout(
  browser: Browser,
  app: Page,
  buyer: TrialBuyer,
  customer: string,
  sessionId: string,
  checkout: URL,
  authenticate: boolean
) {
  for (const outcome of ['fail', 'complete'] as const) {
    // The first buyer must complete a challenge without a prior decline.
    // A second buyer rejects a challenge, then uses a standard card in the
    // same Checkout once both Stripe and Mintenance confirm no activation.
    if (authenticate && outcome === 'fail') continue;
    // Like a native external browser, this context has no app cookies.
    // Reopen the same session only after a confirmed test authentication failure.
    const external = await browser.newContext(mobileOptions);
    try {
      const page = await external.newPage();
      assert.equal((await external.cookies(origin)).length, 0);
      await page.goto(checkout.href, { waitUntil: 'domcontentloaded' });
      if (outcome === 'fail') {
        await submitHostedTrial(page, sessionId, 'agency', true);
        await simulated3DS(page, sessionId, outcome);
        step(
          'verify failed authentication leaves checkout open and access inactive'
        );
        await verifyAgencyAuthentication(customer, 'failed', undefined, page);
        const rejected = await stripe.checkout.sessions.retrieve(sessionId);
        assert.equal(rejected.livemode, false);
        assert.equal(rejected.customer, customer);
        assert.equal(rejected.status, 'open');
        assert.equal(rejected.subscription, null);
        assert.equal(
          (await stripe.subscriptions.list({ customer, status: 'all' })).data
            .length,
          0
        );
        const status = await localJson(app, '/api/subscriptions/trial/status', {
          sessionId,
        });
        assert.equal(status.status, 'open');
        assert.equal(status.active, false);
        const row = await reservation(buyer);
        assert.equal(row?.session_id, sessionId);
        assert.equal(row?.subscription_id, null);
        assert.equal(row?.started_at, null);
        const access = await localJson(app, '/api/subscriptions/status');
        assert.equal(access.subscription, null);
        assert.equal(access.trial, null);
        step('PASS · failed test 3D Secure did not start a trial');
        continue;
      }
      const path = '/subscription/trial-return';
      const [navigation] = await Promise.all([
        page.waitForRequest(
          (request) => {
            const target = new URL(request.url());
            return (
              request.isNavigationRequest() &&
              request.frame() === page.mainFrame() &&
              target.origin === origin &&
              target.pathname === path
            );
          },
          { timeout: 90_000 }
        ),
        (async () => {
          await submitHostedTrial(page, sessionId, 'agency', authenticate);
          if (authenticate) await simulated3DS(page, sessionId, outcome);
        })(),
      ]);
      assert.equal(
        new URL(navigation.url()).searchParams.get('session_id'),
        sessionId
      );
      step(
        'check signed-out return heading and removal of the checkout reference'
      );
      const cleanReturn = origin + '/pricing/return-to-app';
      await page.waitForURL(
        (url) =>
          url.href === cleanReturn ||
          (url.origin === origin && url.pathname === path),
        { waitUntil: 'commit', timeout: 60_000 }
      );
      await page
        .getByRole('heading', { name: 'Return to Mintenance', exact: true })
        .waitFor({ timeout: 10_000 });
      await page.waitForURL(cleanReturn, {
        waitUntil: 'commit',
        timeout: 20_000,
      });
      assert.equal(page.url(), cleanReturn);
      await page
        .getByRole('link', { name: 'Sign in on the website' })
        .waitFor({ timeout: 5000 });
      step('verify signed completion and the saved Agency renewal card');
      const sub = await signedCompletion(app, buyer, sessionId, 'agency');
      assert.equal(sub.customer, customer);
      const method =
        sub.default_payment_method ??
        (await agencyCustomer(buyer, customer)).invoice_settings
          .default_payment_method;
      assert.ok(typeof method === 'string');
      if (authenticate) {
        await verifyAgencyAuthentication(customer, 'authenticated', method);
        step(
          'PASS · Stripe confirmed a successful 3D Secure challenge for the saved card'
        );
      } else {
        step(
          'PASS · standard card returned to the signed-out browser with one saved renewal method'
        );
      }
      return sub;
    } finally {
      await external.close();
    }
  }
  throw new SafeFailure('Agency card authentication did not complete.');
}

async function mobileAgencyTrial(browser: Browser, authenticate: boolean) {
  const context = await browser.newContext({
    ...mobileOptions,
    storageState: trialBrowserState(),
  });
  let buyer: TrialBuyer | undefined;
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    page.setDefaultNavigationTimeout(120_000);
    const skip = page.getByRole('button', { name: 'Skip tour', exact: true });
    await page.addLocatorHandler(skip, () => skip.click());
    const email = 'test' + Date.now() + randomInt(1000, 10000) + '@example.com';
    const password =
      process.env.TRIAL_SIGNUP_PASSWORD ??
      'Uk7!' + randomBytes(22).toString('hex').match(/../g)!.join('-');
    buyer = await registerAgencyBuyer(page, email, password);
    await confirmLocalSignup(page, buyer);
    step('sign in and prove a new account starts free without a customer');
    const login = await localJson(page, '/api/auth/login', { email, password });
    assert.equal(login.user?.id, buyer.id);
    const who = await localJson(page, '/api/auth/session');
    assert.equal(who.user?.id, buyer.id);
    const fresh = await db
      .from('profiles')
      .select('role,verified,stripe_customer_id')
      .eq('id', buyer.id)
      .eq('email', email)
      .single();
    assert.ifError(fresh.error);
    assert.deepEqual(fresh.data, {
      role: 'homeowner',
      verified: true,
      stripe_customer_id: null,
    });
    const grants = await db
      .from('early_access_grants')
      .select('user_id')
      .eq('user_id', buyer.id);
    assert.ifError(grants.error);
    assert.deepEqual(grants.data, []);
    assert.equal(await reservation(buyer), null);
    const before = await localJson(page, '/api/subscriptions/status');
    assert.equal(before.subscription, null);
    assert.equal(before.trial, null);
    assert.equal(before.earlyAccess?.eligible, false);

    // Same request body as apps/mobile/src/screens/subscription/queries.ts.
    // No X-Checkout-Client web header, pre-created customer or test clock.
    step(
      'create Agency monthly as a mobile client and check automatic linking'
    );
    const create = () =>
      localJson(page, '/api/subscriptions/create', {
        planType: 'agency',
        billingCycle: 'monthly',
        trialCheckout: true,
        reviewChanges: true,
      });
    const result = await create();
    assert.ok(/^cs_test_[a-zA-Z0-9_]+$/.test(result.trialSessionId));
    assert.equal((await create()).trialSessionId, result.trialSessionId);
    const row = await reservation(buyer);
    assert.ok(row?.id && row.customer_id);
    assert.equal(row.session_id, result.trialSessionId);
    assert.equal(row.subscription_id, null);
    assert.equal(row.started_at, null);
    const customer = await agencyCustomer(buyer, row.customer_id);
    const profile = await db
      .from('profiles')
      .select('id')
      .eq('stripe_customer_id', customer.id)
      .single();
    assert.ifError(profile.error);
    assert.equal(profile.data?.id, buyer.id);
    const session = await stripe.checkout.sessions.retrieve(
      result.trialSessionId,
      {
        expand: ['line_items'],
      }
    );
    assert.equal(session.livemode, false);
    assert.equal(session.status, 'open');
    assert.equal(session.mode, 'subscription');
    assert.equal(session.customer, customer.id);
    assert.equal(session.client_reference_id, row.id);
    assert.equal(session.metadata?.userId, buyer.id);
    assert.equal(session.metadata?.mintenance_target, marker);
    assert.equal(session.metadata?.planType, 'agency');
    assert.equal(session.payment_method_collection, 'always');
    assert.equal(session.amount_total, 0);
    assert.equal(session.line_items?.data.length, 1);
    const item = session.line_items?.data[0];
    assert.equal(item?.quantity, 1);
    assert.equal(item?.price?.currency, 'gbp');
    assert.equal(item?.price?.unit_amount, 4999);
    assert.equal(item?.price?.recurring?.interval, 'month');
    assert.ok(session.url);
    const target = new URL(result.trialCheckoutUrl);
    assert.equal(target.origin, checkoutOrigin);
    assert.ok(!target.username && !target.password);
    assert.equal(new URL(session.url).origin, checkoutOrigin);
    assert.equal(target.pathname, new URL(session.url).pathname);
    assert.ok(target.pathname.split('/').includes(session.id));
    assert.equal(new URL(session.success_url ?? '').origin, origin);
    assert.equal(new URL(session.cancel_url ?? '').origin, origin);
    assert.equal(
      (
        await stripe.subscriptions.list({
          customer: customer.id,
          status: 'all',
        })
      ).data.length,
      0
    );
    const subscription = await agencyCheckout(
      browser,
      page,
      buyer,
      customer.id,
      session.id,
      target,
      authenticate
    );
    step(
      'verify exactly one Agency subscription, premium access and cancellation'
    );
    const confirmation = await localJson(
      page,
      '/api/subscriptions/trial/status',
      {
        sessionId: session.id,
      }
    );
    assert.equal(confirmation.status, 'complete');
    assert.equal(confirmation.active, true);
    assert.equal(confirmation.trialEnd, subscription.trial_end);
    const subscriptions = await stripe.subscriptions.list({
      customer: customer.id,
      status: 'all',
    });
    assert.equal(subscriptions.data.length, 1);
    assert.equal(subscriptions.data[0].id, subscription.id);
    assert.equal(subscription.customer, customer.id);
    const plan = await db
      .from('homeowner_subscriptions')
      .select('id,stripe_customer_id,stripe_subscription_id,plan_type,status')
      .eq('homeowner_id', buyer.id)
      .single();
    assert.ifError(plan.error);
    assert.deepEqual(plan.data, {
      id: row.id,
      stripe_customer_id: customer.id,
      stripe_subscription_id: subscription.id,
      plan_type: 'agency',
      status: 'trial',
    });
    const access = await localJson(page, '/api/subscriptions/feature-access');
    assert.equal(access.tier, 'agency');
    assert.equal(access.status, 'trial');
    assert.equal(access.earlyAccess, false);
    await page.goto('/homeowner/subscription', {
      waitUntil: 'domcontentloaded',
    });
    await page.getByText(/Your free trial ends/).waitFor();
    await cancelTrial(page, subscription.id);
    const status = await localJson(page, '/api/subscriptions/status');
    assert.equal(status.subscription?.cancelAtPeriodEnd, true);
    assert.equal(status.subscription?.planType, 'agency');
    assert.equal(status.requiresSubscription, false);
    const invoices = await stripe.invoices.list({ customer: customer.id });
    assert.equal(invoices.data.length, 1);
    assert.equal(invoices.data[0].amount_paid, 0);
    assert.equal(invoices.data[0].amount_due, 0);
  } finally {
    try {
      if (buyer) await removeAgencyFixture(buyer);
    } finally {
      await context.close();
    }
  }
  step(
    'PASS · verified UK mobile browser signup, Agency trial and cancellation before billing'
  );
}

async function clockCustomer(user: TestUser, clock: string) {
  const customer = await stripe.customers.create({
    test_clock: clock,
    email: user.email,
    metadata: {
      userId: user.id,
      userRole: 'homeowner',
      mintenance_target: marker,
    },
  });
  assert.equal(customer.livemode, false);
  assert.equal(customer.test_clock, clock);
  const updated = await db
    .from('profiles')
    .update({ stripe_customer_id: customer.id })
    .eq('id', user.id)
    .is('stripe_customer_id', null)
    .select('id')
    .single();
  assert.ifError(updated.error);
  const mapped = await db
    .from('profiles')
    .select('id, role')
    .eq('stripe_customer_id', customer.id)
    .single();
  assert.ifError(mapped.error);
  assert.equal(mapped.data?.id, user.id);
  assert.equal(mapped.data?.role, user.role);
  assert.equal(customer.metadata.userId, user.id);
  assert.equal(customer.metadata.mintenance_target, marker);
  assert.equal(customer.email, user.email);
  return customer.id;
}

async function advance(clock: string, time: number) {
  const clocks = stripe.testHelpers.testClocks;
  await clocks.advance(clock, { frozen_time: time });
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const current = await clocks.retrieve(clock);
    assert.equal(current.livemode, false);
    assert.notEqual(current.status, 'internal_failure');
    if (current.status === 'ready' && current.frozen_time === time) return;
    await sleep(1500);
  }
  throw new SafeFailure('The test clock did not become ready in 90 seconds.');
}

// These controls start at Stripe's subscription API, independently of
// Checkout. Do not tag them as completed Checkout sessions in the trial ledger.
async function subscriptionFixture(
  user: TestUser,
  clock: string,
  price: string,
  page: Page,
  decline = false
) {
  const customer = await clockCustomer(user, clock);
  const method = await stripe.paymentMethods.attach(
    decline ? 'pm_card_chargeCustomerFail' : 'pm_card_visa',
    {
      customer,
    }
  );
  assert.equal(method.livemode, false);
  const localId = randomUUID();
  // Model an inherited card for the failed subscription. Only hosted
  // trials have a Checkout ledger row for an explicit subscription override.
  if (decline) {
    const updated = await stripe.customers.update(customer, {
      invoice_settings: { default_payment_method: method.id },
    });
    assert.equal(updated.invoice_settings.default_payment_method, method.id);
  }
  const sub = await stripe.subscriptions.create({
    customer,
    ...(!decline && { default_payment_method: method.id }),
    items: [{ price }],
    trial_period_days: 30,
    trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
    metadata: {
      userId: user.id,
      userRole: 'homeowner',
      homeownerId: user.id,
      dbSubscriptionId: localId,
      planType: 'landlord',
      billingCycle: 'monthly',
      mintenance_target: marker,
    },
  });
  assert.equal(sub.livemode, false);
  assert.equal(sub.test_clock, clock);
  assert.equal(sub.status, 'trialing');
  assert.ok(sub.trial_end && sub.trial_start);
  assert.equal(sub.trial_end - sub.trial_start, 30 * 86400);
  assert.equal(sub.collection_method, 'charge_automatically');
  assert.ok(typeof sub.latest_invoice === 'string');
  const initial = await stripe.invoices.retrieve(sub.latest_invoice);
  assert.equal(initial.amount_due, 0);
  assert.equal(initial.amount_paid, 0);
  // Give the normal provider sync a local link, without granting access.
  const link = await db.from('homeowner_subscriptions').insert({
    id: localId,
    homeowner_id: user.id,
    stripe_customer_id: customer,
    stripe_subscription_id: sub.id,
    plan_type: 'landlord',
    status: 'incomplete',
  });
  assert.ifError(link.error);
  await deliver(page, 'customer.subscription.created', sub);
  return sub;
}

async function verifyBilling(
  browser: Browser,
  clock: string,
  buyer: TestUser,
  control: TestUser,
  failed: TestUser,
  page: Page,
  trial: Stripe.Subscription,
  hosted = false
) {
  assert.equal(trial.test_clock, clock);
  const end = trial.trial_end;
  assert.ok(end);
  step('create a separate cancellation control on the test clock');
  async function linkedControl(user: TestUser, decline: boolean) {
    if (!hosted)
      return subscriptionFixture(
        user,
        clock,
        trial.items.data[0].price.id,
        page,
        decline
      );
    await clockCustomer(user, clock);
    const checkout = await exerciseCheckout(browser, user);
    if (decline) {
      step(
        'select a card that declines at renewal for the third linked Checkout'
      );
      await replaceCard(
        checkout.page,
        user,
        checkout.subscription,
        clock,
        'pm_card_chargeCustomerFail'
      );
    }
    return checkout.subscription;
  }
  const second = await linkedControl(control, false);
  assert.equal(second.trial_end, end);
  step('create a separate decline control on the test clock');
  const third = await linkedControl(failed, true);
  assert.equal(third.trial_end, end);
  for (const [user, sub] of [
    [buyer, trial],
    [control, second],
    [failed, third],
  ] as const) {
    assert.equal(sub.livemode, false);
    assert.equal(sub.test_clock, clock);
    assert.equal(sub.metadata.userId, user.id);
    assert.equal(sub.metadata.mintenance_target, marker);
    assert.ok(typeof sub.customer === 'string');
    const local = await db
      .from('homeowner_subscriptions')
      .select('homeowner_id,stripe_customer_id,status')
      .eq('stripe_subscription_id', sub.id)
      .single();
    assert.ifError(local.error);
    assert.equal(local.data?.homeowner_id, user.id);
    assert.equal(local.data?.stripe_customer_id, sub.customer);
    assert.equal(local.data?.status, 'trial');
  }
  step(
    'PASS · all three customer, profile and subscription links match before billing'
  );

  step(
    'day 29 · confirm no early charge and cancel the control through the app'
  );
  await advance(clock, end - 86_400);
  const before = await stripe.subscriptions.retrieve(trial.id);
  assert.equal(before.status, 'trialing');
  assert.equal(
    before.latest_invoice,
    typeof trial.latest_invoice === 'string'
      ? trial.latest_invoice
      : trial.latest_invoice?.id
  );
  const cancellationPage = await openSettings(browser, control);
  await cancellationPage.getByText(/Your free trial ends/).waitFor();
  await cancelTrial(cancellationPage, second.id);
  step('PASS · scheduled cancellation in the app on day 29');

  step(
    'day 30 · verify a new GBP 24.99 invoice and no invoice for the cancelled trial'
  );
  await advance(clock, end);
  const ended = await stripe.subscriptions.retrieve(second.id, {
    expand: ['latest_invoice'],
  });
  assert.equal(ended.status, 'canceled');
  assert.ok(ended.latest_invoice && typeof ended.latest_invoice !== 'string');
  assert.equal(
    ended.latest_invoice.id,
    typeof second.latest_invoice === 'string'
      ? second.latest_invoice
      : second.latest_invoice?.id
  );
  assert.equal(ended.latest_invoice.amount_paid, 0);
  await deliver(cancellationPage, 'customer.subscription.deleted', ended);
  const cancelled = await db
    .from('homeowner_subscriptions')
    .select('status')
    .eq('homeowner_id', control.id)
    .single();
  assert.ifError(cancelled.error);
  assert.equal(cancelled.data?.status, 'canceled');
  step('PASS · cancellation synced with no new charge');

  const due = await stripe.subscriptions.retrieve(trial.id, {
    expand: ['latest_invoice'],
  });
  assert.ok(due.latest_invoice && typeof due.latest_invoice !== 'string');
  assert.notEqual(due.latest_invoice.id, before.latest_invoice);
  assert.equal(due.latest_invoice.amount_due, 2499);
  assert.equal(due.latest_invoice.currency, 'gbp');

  step(
    'day 30 plus one hour · verify automatic collection without forcing payment'
  );
  await advance(clock, end + 3600);
  const renewed = await stripe.subscriptions.retrieve(trial.id, {
    expand: ['latest_invoice'],
  });
  assert.equal(renewed.livemode, false);
  const invoice = renewed.latest_invoice;
  assert.ok(invoice && typeof invoice !== 'string');
  assert.equal(invoice.id, due.latest_invoice.id);
  if (!invoice.attempt_count)
    throw new SafeFailure(
      'No automatic collection attempt one hour after the trial. Check sandbox invoice finalization and webhook delivery.'
    );
  assert.equal(invoice.status, 'paid');
  assert.equal(invoice.amount_paid, 2499);
  assert.equal(invoice.amount_due, 2499);
  assert.equal(invoice.currency, 'gbp');
  assert.equal(renewed.status, 'active');
  assert.ok(
    invoice.status_transitions.paid_at &&
      invoice.status_transitions.paid_at >= end &&
      invoice.status_transitions.paid_at <= end + 3600
  );

  step(
    'apply the signed invoice twice and verify a single paid receipt and active Landlord account'
  );
  await deliver(page, 'invoice.payment_succeeded', invoice);
  const receipt = await db
    .from('invoice_payments')
    .select('status,amount_paid,currency')
    .eq('invoice_id', invoice.id)
    .eq('subscription_id', trial.id)
    .eq('user_id', buyer.id)
    .single();
  assert.ifError(receipt.error);
  assert.equal(receipt.data?.status, 'paid');
  assert.equal(Number(receipt.data?.amount_paid), 2499);
  assert.equal(receipt.data?.currency, 'gbp');
  const status = await page.request.get(origin + '/api/subscriptions/status', {
    maxRedirects: 0,
  });
  assert.equal(status.status(), 200);
  const account = await status.json();
  assert.equal(account.subscription?.planType, 'landlord');
  assert.equal(account.subscription?.status, 'active');
  assert.equal(account.trial, null);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText('Next billing date', { exact: false }).first().waitFor();
  step(
    'PASS · Landlord trial renewed for GBP 24.99 and the cancelled control stayed at GBP 0.'
  );
  step('verify a declined renewal in Stripe and the app');
  const overdue = await stripe.subscriptions.retrieve(third.id, {
    expand: ['latest_invoice'],
  });
  assert.equal(overdue.livemode, false);
  assert.equal(overdue.status, 'past_due');
  const unpaid = overdue.latest_invoice;
  assert.ok(unpaid && typeof unpaid !== 'string');
  assert.notEqual(
    unpaid.id,
    typeof third.latest_invoice === 'string'
      ? third.latest_invoice
      : third.latest_invoice?.id
  );
  assert.ok(unpaid.attempt_count > 0);
  assert.equal(unpaid.amount_due, 2499);
  assert.equal(unpaid.amount_paid, 0);
  await deliver(page, 'invoice.payment_failed', unpaid);
  const failedPage = await openSettings(browser, failed);
  const plan = await failedPage.request.get(
    origin + '/api/subscriptions/status',
    { maxRedirects: 0 }
  );
  assert.equal(plan.status(), 200);
  const inactive = await plan.json();
  assert.equal(inactive.subscription?.status, 'past_due');
  assert.equal(inactive.requiresSubscription, true);
  assert.equal(inactive.trial, null);
  const failedRecord = await db
    .from('invoice_payments')
    .select('status,amount_paid')
    .eq('invoice_id', unpaid.id)
    .eq('user_id', failed.id)
    .single();
  assert.ifError(failedRecord.error);
  assert.equal(failedRecord.data?.status, 'failed');
  assert.equal(Number(failedRecord.data?.amount_paid), 0);
  step('PASS · GBP 0 collected on the decline and the app requires payment');
  await recoverPayment(failedPage, failed, overdue, unpaid, clock);
}

async function replaceCard(
  page: Page,
  user: TestUser,
  sub: Stripe.Subscription,
  clock: string,
  fixture: 'pm_card_visa' | 'pm_card_chargeCustomerFail'
) {
  assert.equal(sub.livemode, false);
  assert.equal(sub.test_clock, clock);
  assert.equal(sub.metadata.userId, user.id);
  assert.equal(sub.metadata.mintenance_target, marker);
  assert.ok(typeof sub.customer === 'string');
  const card = await stripe.paymentMethods.attach(fixture, {
    customer: sub.customer,
  });
  assert.equal(card.livemode, false);
  assert.equal(card.customer, sub.customer);
  const token = await page.request.get(origin + '/api/csrf', {
    maxRedirects: 0,
  });
  assert.equal(token.status(), 200);
  const csrf = (await token.json()).token;
  assert.ok(typeof csrf === 'string' && csrf.length > 0);
  const result = await page.request.post(origin + '/api/payments/set-default', {
    headers: { origin, 'x-csrf-token': csrf },
    data: { paymentMethodId: card.id },
    maxRedirects: 0,
  });
  assert.equal(result.status(), 200);
  assert.equal((await result.json()).success, true);
  const customer = await stripe.customers.retrieve(sub.customer);
  assert.ok(!customer.deleted && !customer.livemode);
  assert.equal(customer.metadata.userId, user.id);
  assert.equal(customer.invoice_settings.default_payment_method, card.id);
  const latest = await stripe.subscriptions.retrieve(sub.id);
  if (sub.default_payment_method || sub.default_source) {
    assert.equal(latest.default_payment_method, card.id);
  } else {
    assert.equal(latest.default_payment_method, null);
  }
}

async function recoverPayment(
  page: Page,
  user: TestUser,
  sub: Stripe.Subscription,
  invoice: Stripe.Invoice,
  clock: string
) {
  step('recover the linked past-due invoice using the app default-card route');
  assert.equal(invoice.customer, sub.customer);
  assert.equal(invoice.livemode, false);
  assert.equal(invoice.status, 'open');
  assert.equal(invoice.amount_remaining, 2499);
  assert.equal(invoice.currency, 'gbp');
  assert.equal(invoice.test_clock, clock);
  await replaceCard(page, user, sub, clock, 'pm_card_visa');
  step('PASS · Stripe confirmed the replacement card selected in Mintenance');
  const clocks = stripe.testHelpers.testClocks;
  const state = await clocks.retrieve(clock);
  assert.equal(state.livemode, false);
  const next = invoice.next_payment_attempt;
  if (
    next &&
    next > state.frozen_time &&
    next < state.frozen_time + 14 * 86400
  ) {
    step('advance to the next Stripe automatic retry');
    await advance(clock, next + 3600);
  }
  let payment = await stripe.invoices.retrieve(invoice.id);
  if (payment.status !== 'paid') {
    // This is a separate recovery experiment after automatic renewal failed.
    // Never force an initial charge or pay a different invoice.
    assert.equal(payment.livemode, false);
    assert.equal(payment.test_clock, clock);
    assert.equal(payment.id, invoice.id);
    assert.equal(payment.customer, sub.customer);
    assert.equal(payment.status, 'open');
    assert.equal(payment.amount_remaining, 2499);
    assert.equal(payment.currency, 'gbp');
    step(
      'explicit test retry of the same unpaid invoice after the card change'
    );
    payment = await stripe.invoices.pay(
      invoice.id,
      {},
      {
        idempotencyKey: 'qa-recover-' + invoice.id,
      }
    );
  } else {
    step('Stripe automatically recovered the invoice after the card change');
  }
  assert.equal(payment.status, 'paid');
  assert.equal(payment.amount_paid, 2499);
  assert.equal(payment.amount_remaining, 0);
  const current = await stripe.subscriptions.retrieve(sub.id);
  assert.equal(current.latest_invoice, invoice.id);
  assert.equal(current.status, 'active');
  step('apply two paid deliveries and a stale decline to verify recovery');
  await deliver(page, 'invoice.payment_succeeded', payment);
  await deliver(page, 'invoice.payment_failed', invoice);
  const receipt = await db
    .from('invoice_payments')
    .select('status,user_id,subscription_id,amount_paid')
    .eq('invoice_id', invoice.id)
    .single();
  assert.ifError(receipt.error);
  assert.equal(receipt.data?.status, 'paid');
  assert.equal(receipt.data?.user_id, user.id);
  assert.equal(receipt.data?.subscription_id, sub.id);
  assert.equal(Number(receipt.data?.amount_paid), 2499);
  const status = await page.request.get(origin + '/api/subscriptions/status', {
    maxRedirects: 0,
  });
  assert.equal(status.status(), 200);
  const restored = await status.json();
  assert.equal(restored.subscription?.status, 'active');
  assert.equal(restored.subscription?.planType, 'landlord');
  assert.equal(restored.requiresSubscription, false);
  assert.equal(restored.trial, null);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText('Next billing date', { exact: false }).first().waitFor();
  step(
    'PASS · same GBP 24.99 invoice paid once and access restored despite stale decline'
  );
}

async function runClock(
  browser: Browser,
  hosted: boolean,
  pending: TestUser[]
) {
  const users = pending.splice(0, 3);
  try {
    assert.equal(users.length, 3);
    const [buyer, control, failed] = users;
    const clock = await stripe.testHelpers.testClocks.create({
      name: hosted
        ? 'Mintenance hosted Checkout QA'
        : 'Mintenance app subscription controls',
      frozen_time: Math.floor(Date.now() / 1000),
    });
    assert.equal(clock.livemode, false);
    try {
      if (hosted) {
        await clockCustomer(buyer, clock.id);
        const { page, subscription } = await exerciseCheckout(browser, buyer);
        await verifyBilling(
          browser,
          clock.id,
          buyer,
          control,
          failed,
          page,
          subscription,
          true
        );
      } else {
        step(
          'API control only · create a real 30-day Landlord subscription and sync the signed event'
        );
        const { HomeownerSubscriptionService } =
          await import('@/lib/services/subscription/HomeownerSubscriptionService');
        const price = await HomeownerSubscriptionService.recurringPrice(
          'landlord',
          'monthly'
        );
        assert.equal(price.livemode, false);
        assert.equal(price.unit_amount, 2499);
        const page = await openSettings(browser, buyer);
        const trial = await subscriptionFixture(
          buyer,
          clock.id,
          price.id,
          page
        );
        step('API control only · verify the trial in Mintenance settings');
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.getByText(/Your free trial ends/).waitFor();
        await verifyBilling(
          browser,
          clock.id,
          buyer,
          control,
          failed,
          page,
          trial
        );
      }
    } finally {
      await stripe.testHelpers.testClocks.del(clock.id);
    }
  } finally {
    for (const user of users) await user.cleanup();
  }
}

async function requireStrictSignup() {
  step('verify the disposable password write policy');
  const initial = await db.rpc('password_write_mode');
  if (initial.error)
    throw new SafeFailure('Password policy RPC HTTP ' + initial.status + '.');
  // Match e2e-tests.yml, but only on the dedicated disposable CI stack.
  // Keep the guard enabled for the remainder of this database's lifetime.
  if (
    initial.data === 'unavailable' &&
    process.env.TRIAL_SIGNUP_STRICT_CI === '1'
  ) {
    assert.equal(process.platform, 'linux');
    assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, localDb);
    assert.equal(process.env.SUPABASE_TEST_URL, localDb);
    assert.ok(process.env.TRIAL_SIGNUP_PASSWORD);
    step('enable strict signup on the isolated readiness database');
    execFileSync(
      'docker',
      [
        '--host',
        'unix:///var/run/docker.sock',
        'exec',
        'supabase_db_mintenance-readiness',
        'psql',
        '-X',
        '-U',
        'postgres',
        '-d',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
        '-c',
        'UPDATE password_guard.policy SET enforced = true WHERE singleton AND NOT compatibility',
      ],
      { stdio: 'pipe', timeout: 15_000 }
    );
  }
  const mode = await db.rpc('password_write_mode');
  if (mode.error || mode.data !== 'strict')
    throw new SafeFailure(
      'The disposable password write policy is not strict.'
    );
  step('verified strict password writes through the app database client');
}

async function runHostedTrial() {
  assert.equal(process.env.TRIAL_CHECKOUT_BROWSER_TESTS, '1');
  assert.equal(process.env.PAYMENT_BROWSER_TESTS, '1');
  assert.equal(process.env.PAYMENT_SANDBOX_TESTS, '1');
  assert.equal(process.env.INTEGRATION_TESTS, '1');
  assert.equal(process.env.NEXT_PUBLIC_APP_URL, origin);
  assert.equal(process.env.NEXT_PUBLIC_SUPABASE_URL, localDb);
  assert.equal(process.env.SUPABASE_TEST_URL, localDb);
  assert.ok(process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_'));
  assert.ok(
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith('pk_test_')
  );
  assert.ok(process.env.E2E_AUTH_SECRET && process.env.STRIPE_WEBHOOK_SECRET);
  assert.notEqual(stripe, regularStripe, 'Require the isolated Stripe adapter');
  assert.equal((await stripe.balance.retrieve()).livemode, false);
  const browser = await chromium.launch();
  const pending: TestUser[] = [];
  try {
    step('check founding access without checkout');
    await checkFounder(browser);
    // Both independent clocks use confirmed admin-created accounts. Seed
    // them before strict cutover, then exercise real signup independently.
    step('prepare confirmed Landlord and fallback control accounts');
    for (let i = 0; i < 6; i++)
      pending.push(await createTestUser({ role: 'homeowner' }));
    await requireStrictSignup();
    // Keep an uninterrupted hosted return independent of issuer simulation.
    // Each signup uses a fresh customer. Both paths are required to pass.
    step('3D Secure · approve on a fresh Agency buyer');
    await mobileAgencyTrial(browser, true);
    step(
      '3D Secure · reject, then recover with a standard card in the signed-out browser'
    );
    await mobileAgencyTrial(browser, false);
    step('create a new test clock');
    // Keep an incomplete hosted form a hard failure. Run separate API
    // fixtures to diagnose renewal, cancellation and decline independently.
    try {
      await runClock(browser, true, pending);
    } catch (error) {
      const line =
        error instanceof Error
          ? error.stack?.match(/trial-checkout-browser\.ts:(\d+)/)?.[1]
          : '';
      const failure =
        error instanceof SafeFailure
          ? error
          : new SafeFailure(
              'Hosted trial failed during ' +
                checkpoint +
                ' (line ' +
                (line || 'unknown') +
                ').'
            );
      process.stderr.write(failure.message + '\n');
      step('independent API controls · the hosted test still failed');
      try {
        await runClock(browser, false, pending);
      } catch (controlError) {
        const line =
          controlError instanceof Error
            ? controlError.stack?.match(/trial-checkout-browser\.ts:(\d+)/)?.[1]
            : '';
        throw new SafeFailure(
          'Independent control also stopped at ' +
            checkpoint +
            ' (line ' +
            (line || 'unknown') +
            ').'
        );
      }
      throw failure;
    }
  } finally {
    try {
      for (const user of pending) await user.cleanup();
    } finally {
      await browser.close();
    }
  }
}

export async function verifyHostedTrial() {
  try {
    await runHostedTrial();
  } catch (error) {
    // Stripe and Playwright errors can expose hosted checkout URLs, IDs or
    // request bodies. Keep only the predefined stage and safe diagnoses.
    const line =
      error instanceof Error
        ? error.stack?.match(/trial-checkout-browser\.ts:(\d+)/)?.[1]
        : '';
    if (error instanceof SafeFailure)
      throw new SafeFailure(
        error.message + ' (line ' + (line || 'unknown') + ')'
      );
    const category =
      error instanceof Error && error.name === 'TimeoutError'
        ? 'timeout'
        : error instanceof assert.AssertionError
          ? 'assertion'
          : 'request or setup';
    throw new Error(
      'Trial QA stopped during ' +
        checkpoint +
        ' (' +
        category +
        ', line ' +
        (line || 'unknown') +
        ').'
    );
  }
}
