import type Stripe from 'stripe';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { NotFoundError } from '@/lib/errors/api-error';
import { stripe } from '@/lib/stripe';
import { syncHomeownerProviderState } from './homeowner-provider-state';
import { syncContractorProviderState } from './contractor-provider-state';
import { TRIAL_FLOW, type TrialReservation } from './trial-checkout';

function providerId(value: string | { id: string } | null) {
  return typeof value === 'string' ? value : value?.id;
}

type Owner = { id: string; role: string };

// Stripe falls back to the customer's invoice default when the subscription
// has no explicit payment method or source. Only consider this verified owner.
async function hasRenewalMethod(sub: Stripe.Subscription, customerId: string) {
  if (sub.default_payment_method || sub.default_source) return true;
  const customer = await stripe.customers.retrieve(customerId);
  return (
    !customer.deleted &&
    customer.id === customerId &&
    !!(
      customer.invoice_settings.default_payment_method ||
      customer.default_source
    )
  );
}

// The same operation serves the signed webhook and authenticated return.
// A redirect, session ID, or subscription.created event alone grants nothing.
export async function verifyTrialSession(sessionId: string, owner?: Owner) {
  let query = serverSupabase
    .from('subscription_trials')
    .select('*')
    .eq('session_id', sessionId);
  if (owner) query = query.eq('user_id', owner.id).eq('role', owner.role);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error('Unable to verify trial reservation');
  const row: TrialReservation = data;
  if (!row || (owner && (owner.id !== row.user_id || owner.role !== row.role)))
    throw new NotFoundError('Trial checkout not found');
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (
    session.id !== row.session_id ||
    !row.customer_id ||
    providerId(session.customer) !== row.customer_id ||
    session.mode !== 'subscription' ||
    session.metadata?.flow !== TRIAL_FLOW ||
    session.client_reference_id !== row.id ||
    session.metadata.dbSubscriptionId !== row.id
  )
    throw new Error('Trial checkout ownership mismatch');
  if (session.status !== 'complete') {
    return { active: false, status: session.status, trialEnd: null };
  }
  const subId = providerId(session.subscription);
  if (
    !subId ||
    (row.subscription_id && row.subscription_id !== subId) ||
    !['no_payment_required', 'paid'].includes(session.payment_status) ||
    session.amount_total !== 0 ||
    session.payment_method_collection !== 'always'
  )
    throw new Error('Unconfirmed trial checkout');

  const sub = await stripe.subscriptions.retrieve(subId);
  if (
    sub.id !== subId ||
    providerId(sub.customer) !== row.customer_id ||
    sub.metadata.flow !== TRIAL_FLOW ||
    sub.metadata.dbSubscriptionId !== row.id ||
    sub.metadata.userId !== row.user_id ||
    sub.metadata.userRole !== row.role ||
    (row.role === 'contractor' && sub.metadata.contractorId !== row.user_id) ||
    sub.collection_method !== 'charge_automatically'
  )
    throw new Error('Trial subscription ownership mismatch');

  if (!row.subscription_id) {
    const item = sub.items.data[0];
    if (
      !sub.trial_start ||
      !sub.trial_end ||
      sub.items.data.length !== 1 ||
      item?.quantity !== 1 ||
      item.price.id !== row.price_id ||
      item.price.currency !== 'gbp' ||
      item.price.recurring?.interval !==
        (row.billing_cycle === 'yearly' ? 'year' : 'month') ||
      item.price.recurring.interval_count !== 1 ||
      sub.metadata.planType !== row.plan_type ||
      (sub.status === 'trialing' &&
        (sub.pending_setup_intent ||
          sub.trial_end - sub.trial_start !== 30 * 86400 ||
          !(await hasRenewalMethod(sub, row.customer_id))))
    )
      throw new Error('Invalid trial terms or missing payment method');
    const linked = await serverSupabase.rpc('link_subscription_trial', {
      p_user: row.user_id,
      p_reservation: row.id,
      p_customer: row.customer_id,
      p_session: sessionId,
      p_subscription: subId,
      p_price: row.price_id,
      p_started: new Date(sub.trial_start * 1000).toISOString(),
      p_end: new Date(sub.trial_end * 1000).toISOString(),
    });
    if (linked.error) throw new Error('Could not link trial subscription');
  }
  const synced = await (
    row.role === 'homeowner'
      ? syncHomeownerProviderState
      : syncContractorProviderState
  )(sub, row.user_id);
  const active =
    synced.isCurrent &&
    (synced.status === 'active' ||
      (synced.status === 'trial' &&
        !!sub.trial_end &&
        sub.trial_end * 1000 > Date.now()));
  return {
    active,
    status: session.status,
    trialEnd:
      active && synced.status === 'trial' && !sub.cancel_at_period_end
        ? sub.trial_end
        : null,
  };
}

// Subscription events can precede checkout.session.completed. Link only via
// the stored session, and let Stripe retry if checkout is not yet complete.
export async function ensureTrialLinked(sub: Stripe.Subscription) {
  if (sub.metadata?.flow !== TRIAL_FLOW) return;
  const { data, error } = await serverSupabase
    .from('subscription_trials')
    .select('session_id,subscription_id')
    .eq('id', sub.metadata.dbSubscriptionId)
    .eq('customer_id', providerId(sub.customer))
    .single();
  if (
    error ||
    !data?.session_id ||
    (data.subscription_id && data.subscription_id !== sub.id)
  )
    throw new Error('Trial reservation not ready');
  if (!data.subscription_id) {
    const result = await verifyTrialSession(data.session_id);
    if (result.status !== 'complete')
      throw new Error('Trial checkout is not complete yet');
  }
}
