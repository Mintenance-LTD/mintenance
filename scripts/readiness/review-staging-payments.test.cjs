const { test } = require('node:test');
const assert = require('node:assert/strict');
const { review } = require('./review-staging-payments.cjs');
const env = {
  VERCEL_ENV: 'preview',
  MINTENANCE_QA_PREVIEW: 'true',
  NEXT_PUBLIC_SUPABASE_URL: 'https://pzothyoipifjwnypzcuv.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_synthetic',
  STRIPE_SECRET_KEY: 'sk_test_synthetic',
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_synthetic',
};
const id = 'pi_synthetic0001';
const row = {
  auto_release_enabled: false,
  amount: 5,
  currency: 'GBP',
  payment_intent_id: id,
  payment_funding_reservations: {
    payment_intent_id: id,
    gross_minor: 500,
    cash_minor: 400,
    credit_minor: 100,
  },
};
const success = {
  id,
  livemode: false,
  amount: 400,
  amount_received: 400,
  status: 'succeeded',
  currency: 'gbp',
};
function mock(rows, intent = success) {
  return async (url, opts) => {
    assert.equal(opts.method, 'GET');
    assert.equal(opts.redirect, 'error');
    if (
      url.startsWith(
        env.NEXT_PUBLIC_SUPABASE_URL + '/rest/v1/escrow_transactions?'
      )
    ) {
      assert.deepEqual(opts.headers, { apikey: env.SUPABASE_SERVICE_ROLE_KEY });
      return Response.json(rows);
    }
    assert.equal(url, 'https://api.stripe.com/v1/payment_intents/' + id);
    assert.deepEqual(opts.headers, {
      Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY,
    });
    return intent ? Response.json(intent) : new Response(null, { status: 404 });
  };
}
test('review requires isolated QA before any call', async () => {
  let calls = 0;
  for (const key of Object.keys(env)) {
    await assert.rejects(
      review({ env: { ...env, [key]: '' }, request: () => calls++ }),
      /target invalid/
    );
  }
  assert.equal(calls, 0);
});
test('distinguishes partial credit, no reference and conflicting ledger', async () => {
  const result = await review({
    env,
    request: mock([
      row,
      { ...row, payment_intent_id: null },
      { ...row, amount: 9 },
    ]),
  });
  assert.deepEqual(result, {
    held: 3,
    confirmed: 1,
    unlinked: 1,
    unresolved: 1,
  });
});
test('no credit for live, missing, stale or unmatched payments', async () => {
  for (const data of [
    null,
    { ...success, livemode: true },
    { ...success, amount_received: 399 },
    { ...success, status: 'canceled' },
    { ...success, id: 'other' },
  ]) {
    const r = await review({ env, request: mock([row], data) });
    assert.equal(r.unresolved, 1);
    assert.equal(r.confirmed, 0);
  }
  await assert.rejects(
    review({ env, request: mock([{ ...row, auto_release_enabled: true }]) }),
    /Automatic release/
  );
});
