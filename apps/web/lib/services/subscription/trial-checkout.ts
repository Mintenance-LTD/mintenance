import type Stripe from 'stripe';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { BadRequestError, ConflictError } from '@/lib/errors/api-error';
import { getAppUrl } from '@/lib/env';
import { stripe } from '@/lib/stripe';
import { contractorPrice } from './contractor-checkout';
import { HomeownerSubscriptionService } from './HomeownerSubscriptionService';
import type { BillingCycle } from './contractor-provider-state';

export const TRIAL_FLOW = 'mintenance_first_plan_v1';
export type TrialReservation = {
  user_id: string;
  id: string;
  role: 'homeowner' | 'contractor';
  plan_type: 'professional' | 'enterprise' | 'agency' | 'landlord';
  billing_cycle: BillingCycle;
  created_at: string;
  customer_id: string | null;
  price_id: string | null;
  session_id: string | null;
  subscription_id: string | null;
};

const reconcile = () =>
  new ConflictError(
    'Check your subscription settings or contact support before starting another checkout.'
  );

export async function reserveTrial(
  userId: string,
  role: string,
  plan: string,
  cycle: BillingCycle,
  supported: boolean
): Promise<TrialReservation | null> {
  const { data, error } = await serverSupabase.rpc(
    'reserve_subscription_trial',
    {
      p_user: userId,
      p_role: role,
      p_plan: plan,
      p_cycle: cycle,
    }
  );
  if (error || !data)
    throw new Error('Unable to verify subscription eligibility');
  if (data.kind === 'founder')
    throw new ConflictError(
      'Your founding membership already includes premium access. No subscription is needed.'
    );
  if (data.kind === 'standard') return null;
  if (data.kind !== 'trial' || !data.reservation?.id) throw reconcile();
  if (!supported)
    throw new BadRequestError(
      'Please update the app or use the website to review your 30-day trial.'
    );
  return data.reservation as TrialReservation;
}

async function retireExpired(row: TrialReservation) {
  // Compare-and-delete prevents a concurrent confirmation from being discarded.
  const { data, error } = await serverSupabase
    .from('subscription_trials')
    .delete()
    .eq('user_id', row.user_id)
    .eq('id', row.id)
    .is('subscription_id', null)
    .select('id')
    .single();
  if (error || !data) throw reconcile();
}

function redirect(session: Stripe.Checkout.Session) {
  if (
    session.status !== 'open' ||
    !session.url ||
    new URL(session.url).origin !== 'https://checkout.stripe.com'
  )
    throw reconcile();
  return {
    success: true,
    requiresPayment: true,
    trialCheckoutUrl: session.url,
    trialSessionId: session.id,
  };
}

export async function startTrialCheckout(
  row: TrialReservation,
  customerId: string,
  plan: string,
  cycle: BillingCycle
) {
  if (
    row.subscription_id ||
    (row.customer_id && row.customer_id !== customerId)
  )
    throw reconcile();
  const samePlan = row.plan_type === plan && row.billing_cycle === cycle;
  if (row.session_id) {
    const session = await stripe.checkout.sessions.retrieve(row.session_id);
    if (
      session.customer !== customerId ||
      session.client_reference_id !== row.id
    )
      throw reconcile();
    if (session.status === 'open' && samePlan) return redirect(session);
    if (session.status === 'complete') throw reconcile();
    if (session.status === 'open') {
      // Changing plan must invalidate the old link before a new one is issued.
      const expired = await stripe.checkout.sessions.expire(session.id);
      if (expired.status !== 'expired') throw reconcile();
    } else if (session.status !== 'expired') throw reconcile();
    await retireExpired(row);
    const fresh = await reserveTrial(row.user_id, row.role, plan, cycle, true);
    if (
      !fresh ||
      fresh.id === row.id ||
      fresh.plan_type !== plan ||
      fresh.billing_cycle !== cycle
    )
      throw reconcile();
    return createSession(fresh, customerId);
  }
  if (!samePlan) {
    // The previous request may have stopped before storing Stripe's response.
    // Recover it with the original idempotency key before changing plans.
    await createSession(row, customerId);
    throw new ConflictError(
      'The previous checkout has been recovered. Please select your new plan again.'
    );
  }
  return createSession(row, customerId);
}

async function createSession(row: TrialReservation, customerId: string) {
  const history = await stripe.subscriptions.list({
    customer: customerId,
    status: 'all',
    limit: 100,
  });
  if (
    history.has_more ||
    history.data.some((s) => s.status !== 'incomplete_expired')
  )
    throw reconcile();
  const plan = row.plan_type,
    cycle = row.billing_cycle;
  const price =
    plan === 'landlord' || plan === 'agency'
      ? (await HomeownerSubscriptionService.recurringPrice(plan, cycle)).id
      : await contractorPrice(plan, cycle);
  const metadata = {
    flow: TRIAL_FLOW,
    dbSubscriptionId: row.id,
    userId: row.user_id,
    userRole: row.role,
    planType: plan,
    billingCycle: cycle,
    platform: 'mintenance',
    ...(row.role === 'contractor'
      ? { contractorId: row.user_id }
      : { homeownerId: row.user_id, tier: plan }),
  };
  const origin = new URL(getAppUrl()).origin;
  // Stable random letters from this reservation UUID. Every retry must have
  // exactly the same body, including the integration identifier.
  const suffix = row.id
    .slice(0, 8)
    .split('')
    .map((x) => String.fromCharCode(97 + parseInt(x, 16)))
    .join('');
  const age = Date.now() - Date.parse(row.created_at);
  if (!Number.isFinite(age)) throw reconcile();
  if (age > 23 * 3600000) {
    // Stripe may forget old idempotency keys. Do not duplicate an open or
    // completed session if the original response failed to reach the database.
    const sessions = await stripe.checkout.sessions.list({
      customer: customerId,
      limit: 100,
    });
    if (
      sessions.has_more ||
      sessions.data.some(
        (s) => s.client_reference_id === row.id && s.status !== 'expired'
      )
    )
      throw reconcile();
    await retireExpired(row);
    throw new ConflictError('Checkout expired. Please choose your plan again.');
  }
  const session = await stripe.checkout.sessions.create(
    {
      mode: 'subscription',
      payment_method_collection: 'always',
      customer: customerId,
      client_reference_id: row.id,
      metadata,
      line_items: [{ price, quantity: 1 }],
      integration_identifier: 'mintenance_trial_' + suffix,
      subscription_data: {
        trial_period_days: 30,
        trial_settings: { end_behavior: { missing_payment_method: 'cancel' } },
        metadata,
      },
      custom_text: {
        submit: {
          message:
            '£0 today. Your selected plan renews automatically after 30 days. Cancel in subscription settings before the trial ends to avoid a charge.',
        },
      },
      success_url:
        origin + '/subscription/trial-return?session_id={CHECKOUT_SESSION_ID}',
      cancel_url:
        origin +
        '/pricing' +
        (row.role === 'contractor' ? '?audience=contractor' : '') +
        '#plans',
    },
    { idempotencyKey: 'mintenance_trial_' + row.id }
  );
  const { data, error } = await serverSupabase
    .from('subscription_trials')
    .update({
      session_id: session.id,
      customer_id: customerId,
      price_id: price,
    })
    .eq('user_id', row.user_id)
    .eq('id', row.id)
    .is('subscription_id', null)
    .select('id')
    .single();
  if (error || !data) throw reconcile();
  return redirect(session);
}
