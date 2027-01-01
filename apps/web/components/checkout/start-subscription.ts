import {
  planChangeSchema,
  planChangeText,
  type PlanChange,
} from '@mintenance/api-contracts';

export type TrialReview = {
  planType: string;
  billingCycle: 'monthly' | 'yearly';
  proceed: () => void;
};

function openTrialCheckout(
  result: Record<string, unknown>,
  order: Omit<TrialReview, 'proceed'>,
  review: (trial: TrialReview) => void
) {
  if (!('trialCheckoutUrl' in result)) return false;
  const url = result.trialCheckoutUrl;
  const invalid =
    'We could not verify the Stripe checkout link. Please try again.';
  if (typeof url !== 'string') throw new Error(invalid);
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new Error(invalid);
  }
  if (
    target.origin !== 'https://checkout.stripe.com' ||
    target.protocol !== 'https:' ||
    target.username ||
    target.password
  )
    throw new Error(invalid);
  review({
    planType: order.planType,
    billingCycle: order.billingCycle,
    proceed: () => window.location.assign(target.href),
  });
  // Only the authenticated status check after Stripe can confirm a trial.
  return true;
}

export async function startSubscription(
  request: RequestInit,
  review: (trial: TrialReview) => void
) {
  const order = JSON.parse(String(request.body));
  async function send(confirmedChange?: PlanChange) {
    return fetch('/api/subscriptions/create', {
      ...request,
      cache: 'no-store',
      body: JSON.stringify({
        ...order,
        trialCheckout: true,
        reviewChanges: true,
        confirmedChange,
      }),
    });
  }
  const response = await send();
  if (!response.ok) return response;
  const result = await response.clone().json();
  if (openTrialCheckout(result, order, review)) return null;
  if (!result.requiresReview) return response;
  const quote = planChangeSchema.parse(result.review);
  if (!window.confirm(planChangeText(quote))) return null;
  const confirmed = await send(quote);
  if (!confirmed.ok) return confirmed;
  const change = await confirmed.clone().json();
  if (openTrialCheckout(change, order, review)) return null;
  if (change.requiresReview) {
    throw new Error(
      'The invoice has changed. Review the plan again to continue.'
    );
  }
  return confirmed;
}
