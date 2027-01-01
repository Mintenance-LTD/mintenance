/**
 * Stripe Billing simulation only. This does not exercise hosted checkout,
 * Mintenance's webhooks, entitlement checks or the production database.
 *
 * Use a dedicated disposable Stripe sandbox without live integrations.
 * Test keys can also belong to shared test mode, so confirm the sandbox in
 * the Dashboard first. The clock generates sandbox webhook events.
 * Supply MINTENANCE_TRIAL_SANDBOX_KEY via your secret manager. Prefer a
 * restricted test key with read/write access for test clocks, products,
 * prices, customers, payment methods and subscriptions, plus invoice reads.
 *
 *   node scripts/db-tests/trial-renewal-sandbox.mjs --confirm-disposable-sandbox
 *   node --test scripts/db-tests/trial-renewal-sandbox.test.mjs  (offline)
 *
 * A first attempt missing at trial end +2h fails the timing check even when
 * the same invoice is eventually collected by the +74h diagnostic checkpoint.
 *
 * Uses no saved IDs or email addresses. Deletes its own test clock (including
 * its customers and subscriptions) and archives its own test product.
 * https://docs.stripe.com/billing/testing/test-clocks/api-advanced-usage
 * https://docs.stripe.com/testing#declined-payments
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const run = 'mintenance-trial-' + randomUUID();
const start = Math.floor(Date.now() / 1000);
const end = start + 30 * 86_400;
const monthlyPence = Object.freeze({ professional: 2900, agency: 4999 });
const fixtures = [
  ['paid', 'pm_card_visa'],
  ['declined', 'pm_card_chargeCustomerFail'],
  ['cancelled', 'pm_card_visa'],
];

async function advance(clocks, clock, target) {
  await clocks.advance(clock, { frozen_time: target });
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    const snapshot = await clocks.retrieve(clock);
    assert.equal(snapshot.livemode, false);
    assert.notEqual(snapshot.status, 'internal_failure', 'Stripe clock failed');
    if (snapshot.status === 'ready' && snapshot.frozen_time === target) return;
    await sleep(1500);
  }
  throw new Error('Stripe clock timed out');
}

async function newTrial(stripe, clock, product, scenario, method, price) {
  const metadata = { run, scenario, mintenance_target: 'isolated_ci_v1' };
  const customer = await stripe.customers.create({
    test_clock: clock,
    metadata,
  });
  assert.equal(customer.livemode, false);
  assert.equal(customer.test_clock, clock);
  const pm = await stripe.paymentMethods.attach(method, {
    customer: customer.id,
  });
  assert.equal(pm.livemode, false);
  assert.equal(pm.customer, customer.id);
  const sub = await stripe.subscriptions.create({
    customer: customer.id,
    default_payment_method: pm.id,
    collection_method: 'charge_automatically',
    items: [
      {
        price_data: {
          currency: 'gbp',
          unit_amount: price,
          product,
          recurring: { interval: 'month' },
        },
      },
    ],
    trial_period_days: 30,
    trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
    expand: ['latest_invoice'],
    metadata,
  });
  assert.equal(sub.livemode, false);
  assert.equal(sub.test_clock, clock);
  assert.equal(sub.customer, customer.id);
  assert.equal(sub.status, 'trialing');
  assert.equal(sub.trial_end, end);
  assert.equal(sub.latest_invoice.amount_due, 0);
  assert.equal(sub.latest_invoice.amount_paid, 0);
  return {
    scenario,
    subscription: sub.id,
    initialInvoice: sub.latest_invoice.id,
  };
}

function verifyRenewal({ scenario, initialInvoice }, sub, price) {
  const invoice = sub.latest_invoice;
  if (scenario === 'cancelled') {
    assert.equal(sub.status, 'canceled');
    assert.equal(invoice.id, initialInvoice);
    assert.equal(invoice.amount_due, 0);
    assert.equal(invoice.amount_paid, 0);
  } else {
    assert.notEqual(invoice.id, initialInvoice);
    assert.equal(invoice.currency, 'gbp');
    assert.equal(invoice.amount_due, price);
    assert.ok(
      invoice.attempt_count > 0,
      'No automatic payment attempt by the final checkpoint'
    );
    if (scenario === 'paid') {
      assert.equal(sub.status, 'active');
      assert.equal(invoice.status, 'paid');
      assert.equal(invoice.amount_paid, price);
    } else {
      assert.equal(sub.status, 'past_due');
      assert.equal(invoice.status, 'open');
      assert.equal(invoice.amount_paid, 0);
    }
  }
}

// A subscription can appear active while its cycle invoice is still a draft.
// Check the invoice itself, and preserve the original result across retries.
export async function checkRenewals({
  trials,
  plan = 'professional',
  trialEnd,
  advanceTo,
  read,
  output = console,
}) {
  assert.ok(Object.hasOwn(monthlyPence, plan));
  const pending = [];
  const failures = [];
  async function inspect(trial, hours, pendingInvoice) {
    const sub = await read(trial.subscription);
    assert.equal(sub.livemode, false);
    const invoice = sub.latest_invoice;
    const label = trial.scenario + ' at +' + hours + 'h';
    const cycle =
      invoice?.id && invoice.id !== trial.initialInvoice ? invoice : null;
    if (
      hours === 2 &&
      trial.scenario !== 'cancelled' &&
      !(cycle?.attempt_count > 0)
    ) {
      const finalization = cycle?.automatically_finalizes_at;
      const timing = label + ' has no automatic payment attempt';
      failures.push(timing);
      output.error('FAIL timing', timing, {
        subscription: sub.status,
        invoice: cycle?.status ?? 'not created',
        webhooksDeliveredAt: cycle?.webhooks_delivered_at ?? null,
        scheduledFinalizationHoursAfterTrial:
          finalization == null ? null : (finalization - trialEnd) / 3600,
      });
      pending.push({ trial, invoiceId: cycle?.id });
      return;
    }
    try {
      assert.ok(invoice?.id, 'Expected an expanded invoice');
      if (pendingInvoice)
        assert.equal(invoice.id, pendingInvoice, 'Cycle invoice changed');
      if (hours === 2 && trial.scenario !== 'cancelled')
        output.log('PASS timing', label, 'automatic payment attempted');
      verifyRenewal(trial, sub, monthlyPence[plan]);
      output.log(
        'PASS outcome',
        label,
        sub.status,
        invoice.amount_due,
        'pence due',
        invoice.amount_paid,
        'pence paid'
      );
    } catch (error) {
      if (!(error instanceof assert.AssertionError)) throw error;
      failures.push(label + ' failed its billing checks');
      output.error('FAIL outcome', label, error.message);
    }
  }

  await advanceTo(trialEnd + 2 * 3600);
  for (const trial of trials) await inspect(trial, 2);
  if (pending.length) {
    // Stripe may defer invoice finalization for 72 hours while invoice.created
    // delivery is outstanding. Do not force payment or change webhook settings.
    await advanceTo(trialEnd + 74 * 3600);
    for (const { trial, invoiceId } of pending)
      await inspect(trial, 74, invoiceId);
  }
  assert.equal(failures.length, 0, failures.join('. '));
}

export async function simulate(stripe, auditRenewals, plan = 'professional') {
  assert.ok(Object.hasOwn(monthlyPence, plan));
  const price = monthlyPence[plan];
  const clocks = stripe.testHelpers.testClocks;
  // First request is a test-only API. No other objects until it confirms test mode.
  const clock = await clocks.create({ name: run, frozen_time: start });
  assert.equal(clock.livemode, false);
  let productId;
  try {
    const product = await stripe.products.create({
      name: run,
      metadata: { mintenance_target: 'isolated_ci_v1' },
    });
    assert.equal(product.livemode, false);
    productId = product.id;
    const trials = [];
    for (const [scenario, method] of fixtures) {
      trials.push(
        await newTrial(stripe, clock.id, productId, scenario, method, price)
      );
    }
    await advance(clocks, clock.id, end - 86_400);
    for (const { scenario, subscription, initialInvoice } of trials) {
      const current = await stripe.subscriptions.retrieve(subscription);
      assert.equal(current.status, 'trialing');
      assert.equal(current.latest_invoice, initialInvoice);
      if (scenario === 'cancelled') {
        const stopped = await stripe.subscriptions.update(subscription, {
          cancel_at_period_end: true,
        });
        assert.equal(stopped.cancel_at_period_end, true);
      }
    }
    console.log('PASS all three trials still free on day 29');
    await advance(clocks, clock.id, end);
    await checkRenewals({
      trials,
      plan,
      trialEnd: end,
      advanceTo: (target) => advance(clocks, clock.id, target),
      read: (id) =>
        stripe.subscriptions.retrieve(id, { expand: ['latest_invoice'] }),
    });
    if (auditRenewals) await auditRenewals(stripe, trials);
  } finally {
    try {
      await clocks.del(clock.id);
    } finally {
      if (productId) await stripe.products.update(productId, { active: false });
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const key = process.env.MINTENANCE_TRIAL_SANDBOX_KEY;
  if (
    process.argv.length !== 3 ||
    process.argv[2] !== '--confirm-disposable-sandbox' ||
    process.env.NODE_ENV === 'production' ||
    !/^[sr]k_test_[a-zA-Z0-9_]{12,}$/.test(key ?? '')
  ) {
    console.error(
      'Refusing to run. Use --confirm-disposable-sandbox with a dedicated MINTENANCE_TRIAL_SANDBOX_KEY test key outside production.'
    );
    process.exit(2);
  }
  const webRequire = createRequire(
    new URL('../../apps/web/package.json', import.meta.url)
  );
  const Stripe = webRequire('stripe');
  const stripe = new Stripe(key, { maxNetworkRetries: 1, timeout: 20_000 });
  await simulate(stripe).catch((error) => {
    // Provider errors can contain credential fragments. Do not dump raw errors.
    const message =
      error instanceof assert.AssertionError
        ? error.message
        : error.code || error.type || 'Simulation failed';
    console.error(
      'FAIL',
      message,
      'Check this sandbox run and its cleanup:',
      run
    );
    process.exitCode = 1;
  });
}
