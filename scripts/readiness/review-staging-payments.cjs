// Read-only review on the isolated QA deployment. Do not log references,
// provider responses or amounts. This command never edits payment state.
const base = 'https://pzothyoipifjwnypzcuv.supabase.co';

function assertTarget(env) {
  if (
    env.VERCEL_ENV !== 'preview' ||
    env.MINTENANCE_QA_PREVIEW !== 'true' ||
    env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, '') !== base ||
    !env.SUPABASE_SERVICE_ROLE_KEY ||
    !env.STRIPE_SECRET_KEY?.startsWith('sk_test_') ||
    !env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith('pk_test_')
  ) {
    throw new Error('Staging payment review target invalid');
  }
}

async function review({ env = process.env, request = fetch } = {}) {
  assertTarget(env);
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  async function read(url, headers) {
    const res = await request(url, {
      method: 'GET',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
      headers,
    });
    if (res.status === 404 && url.startsWith('https://api.stripe.com/'))
      return {};
    if (!res.ok) throw new Error('Payment review unavailable');
    return res.json();
  }
  const rows = await read(
    base +
      '/rest/v1/escrow_transactions?select=amount,currency,payment_intent_id,auto_release_enabled,payment_funding_reservations!escrow_id(gross_minor,cash_minor,credit_minor,payment_intent_id)&status=eq.held&admin_hold_status=eq.pending_review&limit=26',
    {
      apikey: key,
      ...(key.startsWith('sb_secret_')
        ? {}
        : { Authorization: 'Bearer ' + key }),
    }
  );
  if (!Array.isArray(rows) || rows.length > 25)
    throw new Error('Review batch invalid');
  const summary = {
    held: rows.length,
    unlinked: 0,
    confirmed: 0,
    unresolved: 0,
  };
  for (const row of rows) {
    if (row.auto_release_enabled !== false)
      throw new Error('Automatic release enabled on review hold');
    const id = row.payment_intent_id;
    if (!id) {
      summary.unlinked++;
      continue;
    }
    const raw = row.payment_funding_reservations;
    const reservation = Array.isArray(raw) ? raw.length === 1 && raw[0] : raw;
    if (
      !/^pi_[A-Za-z0-9]{10,60}$/.test(id) ||
      reservation?.payment_intent_id !== id ||
      reservation.gross_minor !== Math.round(Number(row.amount) * 100) ||
      reservation.gross_minor !==
        reservation.credit_minor + reservation.cash_minor ||
      row.currency?.toLowerCase() !== 'gbp'
    ) {
      summary.unresolved++;
      continue;
    }
    const intent = await read(
      'https://api.stripe.com/v1/payment_intents/' + id,
      {
        Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY,
      }
    );
    if (
      intent.id === id &&
      intent.livemode === false &&
      intent.status === 'succeeded' &&
      intent.currency === 'gbp' &&
      intent.amount_received === reservation.cash_minor &&
      intent.amount === reservation.cash_minor
    )
      summary.confirmed++;
    else summary.unresolved++;
  }
  return summary;
}

module.exports = { review };
if (require.main === module) {
  review().then(
    (summary) =>
      console.log('QA payment review counts', JSON.stringify(summary)),
    () => {
      console.error('Unable to verify staging payment holds');
      process.exitCode = 1;
    }
  );
}
