import { serverSupabase } from '@/lib/api/supabaseServer';
import { ConflictError } from '@/lib/errors/api-error';
import { stripe } from '@/lib/stripe';
import { TRIAL_FLOW } from './trial-checkout';

type Owner = { id: string; role: string };
const providerId = (value: string | { id: string } | null) =>
  typeof value === 'string' ? value : value?.id;

/** Resolve only the current, linked subscription created by our hosted trial.
 * A subsequent paid subscription may have a different billing agreement.
 */
async function renewalOverride(
  user: Owner,
  customerId: string,
  methodId: string
) {
  if (user.role !== 'homeowner' && user.role !== 'contractor') return null;
  const { data: trial, error } = await serverSupabase
    .from('subscription_trials')
    .select('id,user_id,role,customer_id,subscription_id')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error)
    throw new Error('Unable to verify the subscription payment method');
  if (!trial?.subscription_id || trial.role !== user.role) return null;
  if (trial.user_id !== user.id || trial.customer_id !== customerId)
    throw new ConflictError('Subscription customer mismatch');

  const { data: current, error: currentError } = await serverSupabase
    .from(
      user.role === 'homeowner'
        ? 'homeowner_subscriptions'
        : 'contractor_subscriptions'
    )
    .select(
      'id,stripe_subscription_id,stripe_customer_id,status,cancel_at_period_end'
    )
    .eq(user.role === 'homeowner' ? 'homeowner_id' : 'contractor_id', user.id)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (currentError)
    throw new Error('Unable to verify the current subscription');
  if (
    !current ||
    current.id !== trial.id ||
    current.cancel_at_period_end ||
    !['trial', 'active', 'past_due', 'unpaid'].includes(current.status)
  )
    return null;
  if (
    current.stripe_customer_id !== customerId ||
    current.stripe_subscription_id !== trial.subscription_id
  )
    throw new ConflictError('Subscription reference mismatch');

  const sub = await stripe.subscriptions.retrieve(trial.subscription_id);
  if (
    sub.id !== trial.subscription_id ||
    providerId(sub.customer) !== customerId ||
    sub.metadata?.flow !== TRIAL_FLOW ||
    sub.metadata.dbSubscriptionId !== trial.id ||
    sub.metadata.userId !== user.id ||
    sub.metadata.userRole !== user.role ||
    sub.metadata[
      user.role === 'contractor' ? 'contractorId' : 'homeownerId'
    ] !== user.id
  )
    throw new ConflictError('Subscription ownership mismatch');
  if (
    sub.collection_method !== 'charge_automatically' ||
    sub.cancel_at_period_end ||
    sub.cancel_at ||
    !['trialing', 'active', 'past_due', 'unpaid'].includes(sub.status)
  )
    return null;

  // If the subscription inherits the customer default, preserve that behaviour.
  const explicit =
    providerId(sub.default_payment_method) ?? providerId(sub.default_source);
  return explicit && explicit !== methodId ? sub.id : null;
}

/** Call only after verifying that the requested method belongs to this customer.
 * A failed write is surfaced to the caller. Repeating the selection is safe.
 */
export async function updateDefault(
  user: Owner,
  customerId: string,
  methodId: string
) {
  const subId = await renewalOverride(user, customerId, methodId);
  await stripe.customers.update(customerId, {
    invoice_settings: { default_payment_method: methodId },
  });
  if (subId) {
    await stripe.subscriptions.update(subId, {
      default_payment_method: methodId,
      proration_behavior: 'none',
    });
  }
}
