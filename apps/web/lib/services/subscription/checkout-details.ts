import type Stripe from 'stripe';
import { subscriptionCheckoutSchema } from '@mintenance/api-contracts';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { ConflictError, NotFoundError } from '@/lib/errors/api-error';
import {
  stripe,
  getInvoiceClientSecret,
  getInvoiceSubscriptionId,
} from '@/lib/stripe';
import { PLAN_PRICING } from './plan-pricing';
import { HomeownerSubscriptionService } from './HomeownerSubscriptionService';

const providerId = (value: string | { id: string } | null | undefined) =>
  typeof value === 'string' ? value : value?.id;

function mismatch(): never {
  throw new ConflictError(
    'This checkout is no longer available. Review your subscription before retrying.'
  );
}

export function recurringPlan(role: string, price: Stripe.Price) {
  const interval = price.recurring?.interval;
  if (
    price.currency !== 'gbp' ||
    price.recurring?.interval_count !== 1 ||
    (interval !== 'month' && interval !== 'year') ||
    !price.unit_amount
  )
    mismatch();
  const annual = interval === 'year';
  const plans =
    role === 'homeowner'
      ? Object.values(HomeownerSubscriptionService.PLAN_PRICING).map((p) => ({
          name: p.name,
          amount: Math.round((annual ? p.yearly : p.monthly) * 100),
        }))
      : [PLAN_PRICING.professional, PLAN_PRICING.enterprise].map((p) => ({
          name: p.name,
          amount: p.amount * (annual ? 10 : 1),
        }));
  const plan = plans.find((p) => p.amount === price.unit_amount);
  if (!plan) mismatch();
  return { plan: plan.name, recurringPence: plan.amount, interval };
}

export async function checkoutDetails(
  user: { id: string; role: string },
  ref: string
) {
  if (user.role !== 'homeowner' && user.role !== 'contractor') mismatch();
  const homeowner = user.role === 'homeowner';
  const { data: row, error } = await serverSupabase
    .from(homeowner ? 'homeowner_subscriptions' : 'contractor_subscriptions')
    .select('stripe_customer_id,stripe_subscription_id')
    .eq('id', ref)
    .eq(homeowner ? 'homeowner_id' : 'contractor_id', user.id)
    .maybeSingle();
  if (error || !row?.stripe_subscription_id || !row.stripe_customer_id)
    throw new NotFoundError('Checkout unavailable');

  const sub = await stripe.subscriptions.retrieve(row.stripe_subscription_id, {
    expand: ['latest_invoice.confirmation_secret'],
  });
  const invoice = sub.latest_invoice;
  const secret = getInvoiceClientSecret(invoice);
  if (
    sub.id !== row.stripe_subscription_id ||
    providerId(sub.customer) !== row.stripe_customer_id ||
    sub.metadata?.[homeowner ? 'userId' : 'contractorId'] !== user.id ||
    sub.cancel_at_period_end ||
    sub.cancel_at ||
    !['incomplete', 'active', 'trialing', 'past_due'].includes(sub.status) ||
    !invoice ||
    typeof invoice === 'string' ||
    !secret ||
    getInvoiceSubscriptionId(invoice) !== sub.id ||
    providerId(invoice.customer) !== row.stripe_customer_id ||
    invoice.status !== 'open' ||
    invoice.currency !== 'gbp' ||
    !Number.isSafeInteger(invoice.amount_remaining) ||
    invoice.amount_remaining <= 0 ||
    sub.items.data.length !== 1 ||
    sub.items.has_more
  )
    mismatch();

  // During a pending change the paid item still refers to the previous plan.
  const current = sub.items.data[0];
  const pending = sub.pending_update?.subscription_items;
  if (
    !current ||
    current.quantity !== 1 ||
    (sub.pending_update &&
      (pending?.length !== 1 ||
        !pending[0]?.price ||
        sub.pending_update.expires_at <= Date.now() / 1000))
  )
    mismatch();
  const requested = pending?.[0];
  if (requested?.quantity != null && requested.quantity !== 1) mismatch();
  const rawPrice = requested?.price ?? current.price;
  const price =
    typeof rawPrice === 'string'
      ? await stripe.prices.retrieve(rawPrice)
      : rawPrice;
  const plan = recurringPlan(user.role, price);
  const billed = invoice.lines.data.find(
    (line) =>
      providerId(line.pricing?.price_details?.price) === price.id &&
      line.amount >= 0
  );
  if (!billed || billed.period.end <= Date.now() / 1000) mismatch();
  return subscriptionCheckoutSchema.parse({
    ...plan,
    invoiceId: invoice.id,
    clientSecret: secret,
    duePence: invoice.amount_remaining,
    taxPence:
      invoice.total_taxes?.reduce((sum, tax) => sum + tax.amount, 0) ?? 0,
    renewsAt: billed.period.end,
    adjustment: Boolean(requested),
  });
}
