import { Alert } from 'react-native';
import type { SubscriptionPlan } from './types';

export function trialOfferText(plan: SubscriptionPlan): string {
  const interval = plan.billingCycle === 'monthly' ? 'month' : 'year';
  return (
    'If this is your first paid plan and you qualify, pay £0 for 30 days. Add a payment method at checkout. Then we charge £' +
    plan.price.toFixed(2) +
    ' per ' +
    interval +
    ' automatically. Cancel in Subscription settings before the trial ends to avoid a charge.'
  );
}

export function handleSubscribePress(args: {
  plan: SubscriptionPlan;
  showTrialOffer: boolean;
  onSubscribe: (planType: string) => void;
}): void {
  const { plan, showTrialOffer, onSubscribe } = args;
  const trialOffer = plan.price > 0 && showTrialOffer;
  Alert.alert(
    trialOffer ? 'Review ' + plan.name : 'Subscribe',
    trialOffer
      ? trialOfferText(plan) +
          ' Check the price and date at checkout before confirming.'
      : 'Subscribe to the ' + plan.name + ' plan?',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: trialOffer ? 'Continue' : 'Subscribe',
        onPress: () => onSubscribe(plan.id),
      },
    ]
  );
}

export function confirmCancelSubscription(onConfirm: () => void): void {
  Alert.alert(
    'Cancel Subscription',
    'Your subscription will remain active until the end of the current billing period.',
    [
      { text: 'Keep Subscription', style: 'cancel' },
      { text: 'Cancel', style: 'destructive', onPress: onConfirm },
    ]
  );
}
