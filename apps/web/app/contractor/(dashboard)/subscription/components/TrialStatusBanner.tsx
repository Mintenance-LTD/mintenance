import { TrialRenewal } from '@/components/checkout/TrialTerms';
import type { Subscription } from '@/lib/services/subscription/SubscriptionService';

export function TrialStatusBanner({
  subscription,
}: {
  subscription: Pick<
    Subscription,
    | 'trialEnd'
    | 'currentPeriodEnd'
    | 'cancelAtPeriodEnd'
    | 'amount'
    | 'billingCycle'
  >;
}) {
  const {
    trialEnd,
    currentPeriodEnd,
    cancelAtPeriodEnd,
    amount,
    billingCycle,
  } = subscription;
  return (
    <TrialRenewal
      end={trialEnd ?? currentPeriodEnd}
      cancelled={cancelAtPeriodEnd}
      price={
        amount > 0
          ? amount.toLocaleString('en-GB', {
              style: 'currency',
              currency: 'GBP',
            })
          : null
      }
      interval={
        billingCycle === 'yearly'
          ? 'year'
          : billingCycle === 'monthly'
            ? 'month'
            : null
      }
    />
  );
}
