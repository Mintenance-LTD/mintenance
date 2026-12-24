import { planChangeSchema, type PlanChange } from '@mintenance/api-contracts';
import type Stripe from 'stripe';
import { ConflictError } from '@/lib/errors/api-error';

export class ReviewRequired extends Error {
  constructor(readonly review: PlanChange) {
    super('Review the updated invoice before changing your subscription.');
  }
}

// Currency and price are selected by the server. Recalculate on confirmation,
// using the same proration instant for the preview and actual provider update.
export async function reviewChange(
  stripe: Stripe,
  subscription: Stripe.Subscription,
  priceId: string,
  terms: Pick<PlanChange, 'plan' | 'recurringPence' | 'interval'>,
  accepted?: PlanChange
) {
  const item = subscription.items.data[0];
  if (
    !item ||
    item.quantity !== 1 ||
    subscription.items.data.length !== 1 ||
    subscription.cancel_at_period_end ||
    subscription.cancel_at ||
    !['active', 'trialing'].includes(subscription.status)
  ) {
    throw new ConflictError(
      'Review your current subscription before changing plans.'
    );
  }
  const now = Math.floor(Date.now() / 1000);
  const prorationDate =
    accepted &&
    accepted.prorationDate <= now &&
    accepted.prorationDate >= now - 300
      ? accepted.prorationDate
      : now;
  const preview = await stripe.invoices.createPreview({
    subscription: subscription.id,
    subscription_details: {
      items: [{ id: item.id, price: priceId, quantity: 1 }],
      proration_behavior: 'always_invoice',
      proration_date: prorationDate,
    },
  });
  const line = preview.lines.data.find((l) => {
    const price = l.pricing?.price_details?.price;
    return (
      (typeof price === 'string' ? price : price?.id) === priceId &&
      l.amount >= 0
    );
  });
  const renewsAt =
    subscription.trial_end && subscription.trial_end > now
      ? subscription.trial_end
      : line?.period.end;
  if (preview.currency !== 'gbp' || !renewsAt || renewsAt <= now)
    throw new ConflictError('Unable to verify renewal terms.');
  const review = planChangeSchema.parse({
    ...terms,
    priceId,
    itemId: item.id,
    prorationDate,
    renewsAt,
    duePence: preview.amount_due,
    taxPence:
      preview.total_taxes?.reduce((sum, tax) => sum + tax.amount, 0) ?? 0,
  });
  if (
    !accepted ||
    Object.keys(review).some(
      (key) =>
        review[key as keyof PlanChange] !== accepted[key as keyof PlanChange]
    )
  )
    throw new ReviewRequired(review);
  return prorationDate;
}
