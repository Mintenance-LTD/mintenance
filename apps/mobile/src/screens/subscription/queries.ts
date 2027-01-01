import {
  subscriptionCheckoutSchema,
  planChangeSchema,
  planChangeText,
  type PlanChange,
} from '@mintenance/api-contracts';
import { useRef } from 'react';
import { Alert } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useStripe } from '@stripe/stripe-react-native';
import { mobileApiClient } from '../../utils/mobileApiClient';
import { mobileScheme } from '../../config/mobileScheme';
import { logger } from '../../utils/logger';
import type { SubscriptionStatus } from './types';
import {
  postSubscription,
  runHostedTrial,
  verifyHostedTrial,
} from './hostedTrial';

/**
 * React Query hooks for the Subscription screen.
 * Extracted 2026-05-09 (AUDIT_PUNCH_LIST P2 #44f).
 *
 * 2026-05-23 audit-18:
 *   - P1: status now reads through the canonical /api/subscriptions/status
 *     (was direct supabase + hardcoded requiresSubscription:false, so
 *     expired trials / missing plans / early-access entitlement were all
 *     misreported).
 *   - P1: subscribe mutation actually presents the Stripe PaymentSheet
 *     when the server signals requiresPayment + returns the bundle.
 *     Previously the alert claimed payment was required and then no
 *     payment path existed — leaving users stuck.
 *   - P2: status query key now includes user.id so logging out and into
 *     another account with the same role can't reuse stale state.
 */

interface PaymentSheetBundle {
  clientSecret: string;
  ephemeralKeySecret: string;
  customerId: string;
}

function ask(message: string, action: string): Promise<boolean> {
  return new Promise((resolve) =>
    Alert.alert(
      'Review subscription',
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: action, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    )
  );
}

interface SubscribeResponse {
  success?: boolean;
  requiresReview?: boolean;
  review?: unknown;
  trialCheckoutUrl?: string;
  trialSessionId?: string;
  subscriptionId?: string | null;
  stripeSubscriptionId?: string | null;
  clientSecret?: string | null;
  requiresPayment?: boolean;
  paymentSheet?: PaymentSheetBundle | null;
  isUpgrade?: boolean;
}

export function useSubscriptionStatusQuery(role: string, userId?: string) {
  return useQuery({
    queryKey: ['subscription-status', role, userId ?? null],
    queryFn: async ({ signal }): Promise<SubscriptionStatus> => {
      // /api/subscriptions/status runs TrialService.requiresSubscription
      // and getEarlyAccessEntitlement server-side. Direct supabase reads
      // here would skip both of those — see audit-18 task #98.
      return mobileApiClient.get<SubscriptionStatus>(
        '/api/subscriptions/status',
        { signal }
      );
    },
    enabled: !!userId,
  });
}

export function useSubscribeMutation(userId?: string) {
  const queryClient = useQueryClient();
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  // Keep the opaque reference only in this screen's memory, scoped to the
  // initiating account. Never persist a Checkout URL in mutation data.
  const pending = useRef<{ owner?: string; sessionId: string } | null>(null);

  const mutation = useMutation({
    retry: false,
    mutationFn: async (
      planType: string | null
    ): Promise<
      'submitted' | 'active' | Awaited<ReturnType<typeof runHostedTrial>>
    > => {
      if (pending.current && pending.current.owner === userId) {
        return verifyHostedTrial(pending.current.sessionId);
      }
      if (!planType) return 'cancelled';
      const send = (confirmedChange?: PlanChange) =>
        postSubscription<SubscribeResponse>('/api/subscriptions/create', {
          planType,
          billingCycle: 'monthly',
          ...(planType !== 'free' && { trialCheckout: true }),
          reviewChanges: true,
          confirmedChange,
        });
      let res = await send();
      if (res.requiresReview) {
        const quote = planChangeSchema.parse(res.review);
        if (!(await ask(planChangeText(quote), 'Confirm charge')))
          return 'cancelled';
        res = await send(quote);
      }
      if (
        !res.requiresReview &&
        (res.trialCheckoutUrl != null || res.trialSessionId != null)
      ) {
        return runHostedTrial(
          res.trialCheckoutUrl,
          res.trialSessionId,
          (sessionId) => {
            pending.current = { owner: userId, sessionId };
          }
        );
      }
      // Basic is the default. It need not create a billing record.
      if (
        planType === 'free' &&
        res.success === true &&
        res.requiresPayment === false &&
        !res.requiresReview
      )
        return 'active';
      if (
        res.requiresReview ||
        !res.subscriptionId ||
        typeof res.requiresPayment !== 'boolean'
      )
        throw new Error('Please review your plan again before continuing.');
      if (!res.requiresPayment) return 'active';

      // Server says payment is required but couldn't ship the mobile
      // PaymentSheet bundle (clientSecret only). We can't present the
      // sheet without all three values — surface that clearly rather
      // than dropping the user on a broken alert.
      if (!res.paymentSheet) {
        throw new Error(
          'Payment required but the payment sheet could not be prepared. Please try again or finish from the web app.'
        );
      }

      const { clientSecret, ephemeralKeySecret, customerId } = res.paymentSheet;
      const result = subscriptionCheckoutSchema.safeParse(
        await mobileApiClient.get<unknown>(
          '/api/subscriptions/checkout?ref=' +
            encodeURIComponent(res.subscriptionId)
        )
      );
      if (!result.success || result.data.clientSecret !== clientSecret)
        throw new Error('This invoice has changed. Review your plan again.');
      const { duePence, taxPence, plan, recurringPence, interval, renewsAt } =
        result.data;
      const money = (n: number) => '£' + (n / 100).toFixed(2);
      const renewal = new Date(renewsAt * 1000).toLocaleDateString('en-GB', {
        timeZone: 'Europe/London',
      });
      if (
        !(await ask(
          plan +
            ' plan. Due now ' +
            money(duePence) +
            '. Invoice tax ' +
            money(taxPence) +
            '. Renews automatically at ' +
            money(recurringPence) +
            ' per ' +
            interval +
            ' from ' +
            renewal +
            '. Cancel renewal before this date in subscription settings. ' +
            (interval === 'year'
              ? 'Annual plans include a 30-day money-back guarantee. '
              : '') +
            'Contact Support for refunds.',
          'Continue to payment'
        ))
      )
        return 'cancelled';
      const initResult = await initPaymentSheet({
        merchantDisplayName: 'Mintenance',
        customerId,
        customerEphemeralKeySecret: ephemeralKeySecret,
        paymentIntentClientSecret: clientSecret,
        allowsDelayedPaymentMethods: false,
        returnURL: `${mobileScheme}://subscription-return`,
      });
      if (initResult.error) {
        logger.warn('Subscription initPaymentSheet failed', {
          message: initResult.error.message,
        });
        throw new Error(initResult.error.message);
      }

      const presentResult = await presentPaymentSheet();
      if (presentResult.error) {
        if (presentResult.error.code === 'Canceled') {
          return 'cancelled';
        }
        logger.warn('Subscription presentPaymentSheet failed', {
          message: presentResult.error.message,
        });
        throw new Error(presentResult.error.message);
      }

      return 'submitted';
    },
    onSuccess: (outcome) => {
      if (outcome !== 'trial-pending' && pending.current?.owner === userId) {
        pending.current = null;
      }
      queryClient.invalidateQueries({ queryKey: ['subscription-status'] });
      if (outcome === 'cancelled') return;
      if (outcome === 'trial-pending') {
        Alert.alert(
          'Checking trial status',
          'We could not confirm your trial yet. Pull down to refresh or tap Check status. This will not start another checkout.'
        );
      } else if (typeof outcome === 'object' && outcome.trialEnd) {
        // A completed checkout can now be paid or scheduled to end.
        // The server returns a date only for a trial still set to renew.
        Alert.alert(
          'Trial confirmed',
          'To avoid the first charge, cancel before ' +
            new Date(outcome.trialEnd * 1000).toLocaleDateString('en-GB', {
              timeZone: 'Europe/London',
            }) +
            ' in Subscription settings.'
        );
      } else if (outcome === 'submitted') {
        Alert.alert(
          'Payment submitted',
          'Check your subscription status for confirmation.'
        );
      } else {
        Alert.alert(
          'Subscription updated',
          'Check your current plan for details.'
        );
      }
    },
    onError: (err: Error) => {
      Alert.alert('Error', err.message || 'Failed to subscribe.');
    },
  });
  return {
    ...mutation,
    pendingVerification: !!pending.current && pending.current.owner === userId,
    retryVerification: () => mutation.mutate(null),
  };
}

export function useCancelSubscriptionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      return mobileApiClient.post('/api/subscriptions/cancel', {
        cancelAtPeriodEnd: true,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscription-status'] });
      Alert.alert(
        'Cancelled',
        'Your subscription will end at the current billing period.'
      );
    },
    onError: (err: Error) => {
      Alert.alert('Error', err.message || 'Failed to cancel subscription.');
    },
  });
}
