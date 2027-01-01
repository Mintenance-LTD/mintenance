import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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

async function checkChallenge(page: Page) {
  const challenge = page
    .getByText(
      /verify (that )?you (are|'re) human|security check|complete the captcha|checking your browser|confirm you are human/i
    )
    .or(
      page.locator(
        'iframe[title*="challenge" i], iframe[title*="verification" i]'
      )
    )
    .filter({ visible: true })
    .first();
  if (await challenge.isVisible())
    throw new SafeFailure(
      'Hosted Checkout requested interactive verification. Stopped before automated completion.'
    );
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
  const page = await browser.newPage({ baseURL: origin, locale: 'en-GB' });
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
  for (const name of ['Reject Non-Essential', 'Skip tour']) {
    const button = page.getByRole('button', { name, exact: true });
    await page.addLocatorHandler(button, () => button.click());
  }
  await page.goto('/homeowner/subscription', { waitUntil: 'domcontentloaded' });
  return page;
}

async function reservation(user: TestUser) {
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

// Use only the hosted Checkout test form. Never fill a card on the app,
// another origin, a live session, or a redirect to a third-party wallet.
async function fillTestCheckout(page: Page) {
  assert.equal(new URL(page.url()).origin, checkoutOrigin);
  await checkChallenge(page);
  const number = page
    .locator('#cardNumber, input[autocomplete="cc-number"]')
    .first();
  const chooseCard = page
    .getByRole('button', { name: /^Card$/i })
    .or(
      page.locator(
        '#card-accordion-item-button, [data-testid="payment-method-card"]'
      )
    )
    .filter({ visible: true })
    .first();
  await number
    .filter({ visible: true })
    .or(chooseCard)
    .first()
    .waitFor({ timeout: 30_000 })
    .catch(async () => {
      await checkChallenge(page);
      throw new SafeFailure(
        'Stripe Checkout did not offer card payment in this sandbox.'
      );
    });
  if (!(await number.isVisible())) await chooseCard.click();
  await number.waitFor({ timeout: 30_000 }).catch(async () => {
    await checkChallenge(page);
    throw new SafeFailure(
      'Stripe did not show a card form. Check the sandbox payment methods and hosted checkout UI.'
    );
  });
  assert.equal(new URL(page.url()).origin, checkoutOrigin);
  await number.fill('4242424242424242');
  await page
    .locator('#cardExpiry, input[autocomplete="cc-exp"]')
    .first()
    .fill('1234');
  await page
    .locator('#cardCvc, input[autocomplete="cc-csc"]')
    .first()
    .fill('123');
  const name = page
    .locator('#billingName, input[autocomplete="cc-name"]')
    .first();
  if (await name.isVisible()) await name.fill('Mintenance Test');
  const country = page.locator('select#billingCountry');
  if (await country.isVisible()) await country.selectOption('GB');
  const postcode = page
    .locator('#billingPostalCode, input[autocomplete="postal-code"]')
    .first();
  if (await postcode.isVisible()) await postcode.fill('SW1A 1AA');
}

async function signedCompletion(page: Page, user: TestUser, sessionId: string) {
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
  assert.equal(sub.items.data[0].price.unit_amount, 2499);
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
  assert.equal(local.data?.plan_type, 'landlord');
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
  await page.waitForURL(
    (url) => url.origin === checkoutOrigin && url.pathname.includes(sessionId)
  );
  step('enter the Stripe test payment method');
  await fillTestCheckout(page);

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
        subscription = await signedCompletion(page, user, sessionId);
      } catch (error) {
        webhookError = error;
      } finally {
        await route.continue();
      }
    },
    { times: 1 }
  );
  assert.equal(new URL(page.url()).origin, checkoutOrigin);
  await checkChallenge(page);
  step('submit the hosted test checkout and wait for return');
  await page
    .locator(
      'button[data-testid="hosted-payment-submit-button"], button.SubmitButton, button[type="submit"]'
    )
    .filter({ visible: true })
    .last()
    .click({ noWaitAfter: true });
  await page
    .waitForURL(
      (url) =>
        url.origin === origin && url.pathname === '/subscription/trial-return',
      { timeout: 180_000, waitUntil: 'domcontentloaded' }
    )
    .catch(async () => {
      await checkChallenge(page);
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

async function cancelTrial(page: Page, subscriptionId: string) {
  await page.getByRole('button', { name: 'Cancel trial renewal' }).click();
  await page
    .getByText(/Renewal cancelled.*without a subscription charge/)
    .waitFor();
  const cancelled = await stripe.subscriptions.retrieve(subscriptionId);
  assert.equal(cancelled.cancel_at_period_end, true);
  assert.equal(cancelled.status, 'trialing');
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

// Only the first buyer goes through hosted Checkout. The cancellation
// control uses a second test customer with the identical price and trial.
async function cancellationFixture(
  user: TestUser,
  clock: string,
  price: string,
  page: Page
) {
  const customer = await clockCustomer(user, clock);
  const method = await stripe.paymentMethods.attach('pm_card_visa', {
    customer,
  });
  assert.equal(method.livemode, false);
  const localId = randomUUID();
  const sub = await stripe.subscriptions.create({
    customer,
    default_payment_method: method.id,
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

async function verifyConversion(
  browser: Browser,
  clock: string,
  buyer: TestUser,
  control: TestUser
) {
  await clockCustomer(buyer, clock);
  const { page, subscription: trial } = await exerciseCheckout(browser, buyer);
  assert.equal(trial.test_clock, clock);
  const end = trial.trial_end;
  assert.ok(end);
  step('create a separate cancellation control on the test clock');
  const second = await cancellationFixture(
    control,
    clock,
    trial.items.data[0].price.id,
    page
  );
  assert.equal(second.trial_end, end);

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
  await cancelTrial(cancellationPage, second.id);

  step(
    'day 30 · verify a new GBP 24.99 invoice and no invoice for the cancelled trial'
  );
  await advance(clock, end);
  const ended = await stripe.subscriptions.retrieve(second.id, {
    expand: ['latest_invoice'],
  });
  assert.equal(ended.status, 'canceled');
  assert.ok(ended.latest_invoice && typeof ended.latest_invoice !== 'string');
  assert.equal(ended.latest_invoice.id, second.latest_invoice);
  assert.equal(ended.latest_invoice.amount_paid, 0);
  await deliver(cancellationPage, 'customer.subscription.deleted', ended);
  const cancelled = await db
    .from('homeowner_subscriptions')
    .select('status')
    .eq('homeowner_id', control.id)
    .single();
  assert.ifError(cancelled.error);
  assert.equal(cancelled.data?.status, 'canceled');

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
  try {
    step('check founding access without checkout');
    await checkFounder(browser);
    step('create disposable test users and a new test clock');
    const buyer = await createTestUser({ role: 'homeowner' });
    try {
      const control = await createTestUser({ role: 'homeowner' });
      try {
        const clock = await stripe.testHelpers.testClocks.create({
          name: 'Mintenance isolated trial browser QA',
          frozen_time: Math.floor(Date.now() / 1000),
        });
        assert.equal(clock.livemode, false);
        try {
          await verifyConversion(browser, clock.id, buyer, control);
        } finally {
          // Removing this new test clock also removes its two test customers.
          await stripe.testHelpers.testClocks.del(clock.id);
        }
      } finally {
        await control.cleanup();
      }
    } finally {
      await buyer.cleanup();
    }
  } finally {
    await browser.close();
  }
}

export async function verifyHostedTrial() {
  try {
    await runHostedTrial();
  } catch (error) {
    // Stripe and Playwright errors can expose hosted checkout URLs, IDs or
    // request bodies. Keep only the predefined stage and safe diagnoses.
    if (error instanceof SafeFailure) throw error;
    throw new Error('Trial QA stopped during ' + checkpoint + '.');
  }
}
