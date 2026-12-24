import {
  planChangeSchema,
  planChangeText,
  type PlanChange,
} from '@mintenance/api-contracts';

export async function startSubscription(request: RequestInit) {
  const order = JSON.parse(String(request.body));
  async function send(confirmedChange?: PlanChange) {
    return fetch('/api/subscriptions/create', {
      ...request,
      cache: 'no-store',
      body: JSON.stringify({ ...order, reviewChanges: true, confirmedChange }),
    });
  }
  const response = await send();
  if (!response.ok) return response;
  const result = await response.clone().json();
  if (!result.requiresReview) return response;
  const quote = planChangeSchema.parse(result.review);
  if (!window.confirm(planChangeText(quote))) return null;
  const confirmed = await send(quote);
  if (confirmed.ok && (await confirmed.clone().json()).requiresReview) {
    throw new Error(
      'The invoice has changed. Review the plan again to continue.'
    );
  }
  return confirmed;
}
