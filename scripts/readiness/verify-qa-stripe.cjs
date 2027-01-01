'use strict';
// This test uses one pre-approved QA account. Do not copy its ID, endpoint
// IDs, request/response data or Checkout session URLs into public CI logs.
const { createHash } = require('node:crypto');
const expectedAccount =
  '0cc95df3e31150787dd176052e5d558139c577454c98084a573876cee32ebdc4';
const receiver =
  'https://pzothyoipifjwnypzcuv.supabase.co/functions/v1/stripe-webhook-relay';
const required = [
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.payment_succeeded',
  'invoice.payment_failed',
];

async function verifyQaStripe(keys, request = fetch) {
  const secret = keys.STRIPE_SECRET_KEY || '';
  const publishable = keys.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';
  if (
    !/^sk_test_[A-Za-z0-9]+$/.test(secret) ||
    !/^pk_test_[A-Za-z0-9]+$/.test(publishable)
  ) {
    throw new Error('Stripe QA requires test credentials');
  }
  async function get(resource) {
    const response = await request('https://api.stripe.com/v1/' + resource, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + secret },
    });
    if (!response.ok)
      throw new Error(
        'Stripe QA preflight unavailable (HTTP ' + response.status + ')'
      );
    return response.json();
  }
  const account = await get('account');
  if (
    typeof account.id !== 'string' ||
    createHash('sha256').update(account.id).digest('hex') !== expectedAccount
  ) {
    throw new Error(
      'Refusing to test outside the approved QA Stripe test account'
    );
  }
  // The current QA project's public key has a version character before the
  // account marker. The authoritative account check above uses Stripe's API.
  if (!publishable.startsWith('pk_test_5' + account.id.slice(5))) {
    throw new Error('Stripe QA publishable key does not match the QA project');
  }
  if ((await get('balance')).livemode !== false) {
    throw new Error('Stripe did not confirm QA test mode');
  }
  console.log('QA preflight passed for the approved account in test mode');
  const endpoints = await get('webhook_endpoints?limit=100');
  if (
    !Array.isArray(endpoints.data) ||
    endpoints.has_more !== false ||
    endpoints.data.some((e) => e.livemode !== false)
  ) {
    throw new Error('Unable to verify the Stripe test destinations');
  }
  const active = endpoints.data.filter((e) => e.status === 'enabled');
  const staging = active.filter((e) => e.url === receiver);
  const subscribed = (event) =>
    staging.some(
      (e) => e.enabled_events.includes('*') || e.enabled_events.includes(event)
    );
  console.log(
    'QA destination coverage',
    JSON.stringify({
      enabled: active.length,
      staging: staging.length,
      missing: required.filter((t) => !subscribed(t)),
      invoiceCreated: subscribed('invoice.created'),
    })
  );
  if (
    active.some((e) => {
      const url = new URL(e.url);
      return (
        /(^|\.)mintenance\.co\.uk$/i.test(url.hostname) ||
        url.hostname === 'ukrjudtlvapiajkjbcrd.supabase.co'
      );
    })
  )
    throw new Error('A Stripe test destination points at production');
  return required.filter((event) => !subscribed(event));
}

// A read-only QA build can check its own hidden test key and subscriptions
// without registering a buyer, starting a checkout or sending an event.
if (require.main === module) {
  verifyQaStripe(process.env).then(
    (missing) => {
      if (missing.length) {
        console.error('Required staging Stripe events are missing');
        process.exitCode = 1;
      }
    },
    () => {
      console.error('Could not verify the QA Stripe account and destinations');
      process.exitCode = 1;
    }
  );
}

// Verify the real Stripe event, independently of any locally signed callbacks.
// Only inspect the two newly generated renewal invoice IDs; log counts only.
async function auditRenewals(stripe, trials) {
  const expected = new Map();
  for (const { scenario, subscription } of trials) {
    if (scenario === 'cancelled') continue;
    const sub = await stripe.subscriptions.retrieve(subscription);
    if (sub.livemode !== false || typeof sub.latest_invoice !== 'string')
      throw new Error('Test renewal invoice missing');
    expected.set(
      sub.latest_invoice,
      scenario === 'paid'
        ? 'invoice.payment_succeeded'
        : 'invoice.payment_failed'
    );
  }
  const deadline = Date.now() + 45000;
  const observed = new Set();
  while (expected.size && Date.now() < deadline) {
    const events = await stripe.events.list({
      types: ['invoice.payment_succeeded', 'invoice.payment_failed'],
      limit: 30,
    });
    for (const event of events.data) {
      const invoiceId = event.data.object.id;
      if (event.livemode !== false || expected.get(invoiceId) !== event.type)
        continue;
      observed.add(invoiceId);
      if (event.pending_webhooks === 0) expected.delete(invoiceId);
    }
    if (expected.size)
      await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  console.log(
    'QA renewal event delivery',
    JSON.stringify({
      observed: observed.size,
      confirmed: 2 - expected.size,
      unconfirmed: expected.size,
    })
  );
  if (expected.size) throw new Error('Unconfirmed test invoice deliveries');
}

module.exports = { verifyQaStripe, auditRenewals };
