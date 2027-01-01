/**
 * Read-only subscription queries.
 *
 * Extracted from `SubscriptionService.ts` (2026-04-26). All three
 * functions in this module:
 *   - take a contractor id (or no args)
 *   - perform a SELECT against contractor_subscriptions /
 *     subscription_features
 *   - return a structured object or null on failure
 *
 * No Stripe calls, no DB writes — pure reads. Keeping them in their
 * own module means routes that only need the read path don't pull in
 * the Stripe SDK chunk (which is large).
 */
import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { hasCurrentPlan } from '@/lib/subscription/entitlement';
import { PLAN_PRICING } from './plan-pricing';
import type {
  Subscription,
  SubscriptionFeatures,
  SubscriptionPlan,
  SubscriptionPlanDetails,
} from './types';

/**
 * Get available subscription plans with features.
 *
 * Filters out the 'free' plan because the 'basic' plan serves as the
 * free tier in the UI — exposing both confuses customers.
 */
export async function getAvailablePlans(): Promise<SubscriptionPlanDetails[]> {
  try {
    const { data: features, error } = await serverSupabase
      .from('subscription_features')
      .select(
        'plan_type, max_jobs, max_active_jobs, priority_support, advanced_analytics, custom_branding, api_access'
      )
      .order('plan_type');

    if (error) {
      logger.error('Failed to fetch subscription features', {
        service: 'SubscriptionService',
        error: error.message,
      });
      return [];
    }

    return (features || [])
      .filter((feature) =>
        ['basic', 'professional', 'enterprise'].includes(feature.plan_type)
      )
      .map((feature) => {
        const planPricing = PLAN_PRICING[feature.plan_type as SubscriptionPlan];
        const amountInPence = planPricing?.amount || 0;
        // Convert from pence to pounds for display (free tier is 0)
        const priceInPounds = amountInPence / 100;

        return {
          planType: feature.plan_type as SubscriptionPlan,
          name: planPricing?.name || feature.plan_type,
          price: priceInPounds,
          currency: 'gbp',
          features: {
            maxJobs: feature.max_jobs,
            // Preserve null for unlimited (null || 0 was incorrectly
            // converting unlimited to 0)
            maxActiveJobs: feature.max_active_jobs ?? null,
            prioritySupport: feature.priority_support || false,
            advancedAnalytics: feature.advanced_analytics || false,
            customBranding: feature.custom_branding || false,
            apiAccess: feature.api_access || false,
            // Keep the response shape without publishing unrestricted JSON.
            additionalFeatures: {},
          },
        };
      });
  } catch (err) {
    logger.error('Error getting available plans', {
      service: 'SubscriptionService',
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

/** Resolve features from the current billing row. Legacy profile trial flags
 * do not track Stripe renewals and use a different status vocabulary. */
export async function getSubscriptionFeatures(
  contractorId: string,
  current?: {
    status: string;
    current_period_end: string | null;
    plan_type: string;
  }
): Promise<SubscriptionFeatures | null> {
  try {
    if (!current) {
      const { data: row, error } = await serverSupabase
        .from('contractor_subscriptions')
        .select('status,current_period_end,plan_type')
        .eq('contractor_id', contractorId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      current = row ?? undefined;
    }
    const plan =
      current &&
      hasCurrentPlan(current.status, current.current_period_end) &&
      ['professional', 'enterprise'].includes(current.plan_type)
        ? current.plan_type
        : 'basic';
    const { data: result, error } = await serverSupabase
      .from('subscription_features')
      .select(
        'max_jobs,max_active_jobs,priority_support,advanced_analytics,custom_branding,api_access,additional_features'
      )
      .eq('plan_type', plan)
      .maybeSingle();
    if (error || !result) return null;
    return {
      maxJobs: result.max_jobs,
      maxActiveJobs: result.max_active_jobs ?? null,
      prioritySupport: result.priority_support || false,
      advancedAnalytics: result.advanced_analytics || false,
      customBranding: result.custom_branding || false,
      apiAccess: result.api_access || false,
      additionalFeatures: result.additional_features || {},
    };
  } catch (err) {
    logger.error('Error getting subscription features', {
      service: 'SubscriptionService',
      contractorId,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

/**
 * Get a contractor's current subscription.
 *
 * Returns the most recent subscription that's in any of the active /
 * trialing / billing-issue states. Returns null when the contractor
 * has never subscribed (normal for new contractors) or only has
 * canceled / expired records.
 */
export async function getContractorSubscription(
  contractorId: string
): Promise<Subscription | null> {
  try {
    const { data: subscription, error } = await serverSupabase
      .from('contractor_subscriptions')
      .select('*')
      .eq('contractor_id', contractorId)
      .in('status', [
        'free',
        'trial',
        'active',
        'incomplete',
        'unpaid',
        'past_due',
      ])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      logger.error('Failed to get contractor subscription', {
        service: 'SubscriptionService',
        contractorId,
        error: error.message,
        errorCode: error.code,
        errorDetails: error,
      });
      return null;
    }

    if (!subscription) {
      // No subscription found - this is normal for new contractors
      return null;
    }

    // Get features separately if relation didn't work
    const features = await getSubscriptionFeatures(contractorId, subscription);

    return {
      id: subscription.id,
      contractorId: subscription.contractor_id,
      planType: subscription.plan_type as SubscriptionPlan,
      planName: subscription.plan_name,
      status:
        subscription.status === 'trial' &&
        !hasCurrentPlan(subscription.status, subscription.current_period_end)
          ? 'expired'
          : (subscription.status as Subscription['status']),
      amount: parseFloat(subscription.amount.toString()),
      billingCycle:
        subscription.billing_cycle === 'yearly'
          ? 'yearly'
          : subscription.billing_cycle === 'monthly'
            ? 'monthly'
            : undefined,
      currency: subscription.currency,
      trialStart:
        subscription.status === 'trial' && subscription.current_period_start
          ? new Date(subscription.current_period_start)
          : null,
      trialEnd:
        subscription.status === 'trial' && subscription.current_period_end
          ? new Date(subscription.current_period_end)
          : null,
      currentPeriodStart: subscription.current_period_start
        ? new Date(subscription.current_period_start)
        : null,
      currentPeriodEnd: subscription.current_period_end
        ? new Date(subscription.current_period_end)
        : null,
      canceledAt: subscription.canceled_at
        ? new Date(subscription.canceled_at)
        : null,
      cancelAtPeriodEnd: subscription.cancel_at_period_end || false,
      stripeSubscriptionId: subscription.stripe_subscription_id,
      features: features || {
        maxJobs: null,
        maxActiveJobs: 0,
        prioritySupport: false,
        advancedAnalytics: false,
        customBranding: false,
        apiAccess: false,
        additionalFeatures: {},
      },
    };
  } catch (err) {
    logger.error('Error getting contractor subscription', {
      service: 'SubscriptionService',
      contractorId,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}
