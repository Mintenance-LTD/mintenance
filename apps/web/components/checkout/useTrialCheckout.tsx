'use client';

import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  getContractorPlans,
  getHomeownerPlans,
} from '@/app/pricing/components/pricing-plans';
import { startSubscription, type TrialReview } from './start-subscription';

// Show £0 only after the server has reserved this account's first trial.
export function useTrialCheckout() {
  const [offer, setOffer] = useState<{
    name: string;
    price: number;
    interval: string;
    proceed: () => void;
  } | null>(null);
  function review(trial: TrialReview) {
    const annual = trial.billingCycle === 'yearly';
    const plan = [
      ...getHomeownerPlans(annual),
      ...getContractorPlans(annual),
    ].find(
      (candidate) => candidate.id === trial.planType && candidate.price > 0
    );
    if (!plan || !['monthly', 'yearly'].includes(trial.billingCycle))
      throw new Error(
        'Review your selected plan and billing period before trying again.'
      );
    setOffer({
      name: plan.name,
      price: plan.price,
      interval: plan.billingCycle,
      proceed: trial.proceed,
    });
  }
  const trialDialog = offer && (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) setOffer(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{offer.name} · 30-day free trial</AlertDialogTitle>
          <AlertDialogDescription>
            A payment method is required. After 30 days, Stripe will
            automatically charge £{offer.price} per {offer.interval} unless you
            cancel in subscription settings before the trial ends.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <a
          href='/terms#subscription-trials'
          target='_blank'
          rel='noopener noreferrer'
          className='text-sm underline'
        >
          Trial and cancellation terms
        </a>
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction onClick={offer.proceed}>
            Continue to Stripe · £0 today
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return {
    trialDialog,
    startSubscription: (request: RequestInit) =>
      startSubscription(request, review),
  };
}
