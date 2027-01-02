import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUserFromCookies } from '@/lib/auth';
import { hasCurrentPlan } from '@/lib/subscription/entitlement';
import {
  hasAgencyAccess,
  type AgencyScope,
} from '@/lib/subscription/agency-access';
import { SubscriptionService } from '@/lib/services/subscription/SubscriptionService';
import { getFeatureLimit } from '@/lib/feature-access-config';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { getEarlyAccessEntitlement } from '@/lib/subscription/early-access';
import type { SubscriptionPlan } from '@/lib/services/subscription/SubscriptionService';
import { logger } from '@mintenance/shared';

interface SubscriptionCheckResult {
  allowed: boolean;
  requiresSubscription: boolean;
  subscription?: {
    status: string;
    planType: string;
  };
  message?: string;
}

interface PortfolioModeCheckResult {
  allowed: boolean;
  requiresSubscription: boolean;
  subscriptionStatus: string;
  earlyAccessEligible?: boolean;
  reasonCode?: 'no_profile' | 'missing_subscription' | 'internal_error';
  message?: string;
}

/**
 * Check if contractor has active subscription or valid trial
 */
async function checkSubscriptionAccess(
  action: string,
  contractorId: string
): Promise<SubscriptionCheckResult> {
  try {
    const earlyAccess = await getEarlyAccessEntitlement(contractorId);
    if (earlyAccess.eligible && earlyAccess.role === 'contractor') {
      return {
        allowed: true,
        requiresSubscription: false,
        subscription: {
          status: 'active',
          planType: 'enterprise',
        },
        message:
          'Early access unlocked: full contractor subscription features.',
      };
    }

    const subscription =
      await SubscriptionService.getContractorSubscription(contractorId);
    const entitled =
      subscription &&
      hasCurrentPlan(subscription.status, subscription.currentPeriodEnd);

    // Saved jobs, swiping, and bidding are available on Basic too. A
    // cancelled or unsuccessful premium checkout cannot disable Basic.
    const basicAction = ['save_job', 'swipe_job', 'submit_bid'].includes(
      action
    );
    return {
      allowed: Boolean(entitled || basicAction),
      requiresSubscription: !entitled && !basicAction,
      subscription: entitled
        ? { status: subscription.status, planType: subscription.planType }
        : { status: 'free', planType: 'basic' },
    };
  } catch (err) {
    logger.error('Error checking subscription access', {
      service: 'subscription-check',
      contractorId,
      error: err instanceof Error ? err.message : String(err),
    });

    return {
      allowed: false,
      requiresSubscription: true,
      message:
        'Unable to verify subscription status. Please contact support if issues persist.',
    };
  }
}

/**
 * Middleware helper to block contractor actions if subscription required
 */
export async function requireSubscriptionForAction(
  _request: NextRequest,
  action: string
): Promise<NextResponse | null> {
  const user = await getCurrentUserFromCookies();

  if (!user || user.role !== 'contractor') {
    return null; // Not a contractor, let other middleware handle it
  }

  const checkResult = await checkSubscriptionAccess(action, user.id);

  if (!checkResult.allowed) {
    logger.warn('Contractor action blocked due to subscription requirement', {
      service: 'subscription-check',
      contractorId: user.id,
      action,
    });

    return NextResponse.json(
      {
        error: 'Subscription required',
        message:
          checkResult.message ||
          'Please subscribe to continue using this feature.',
        requiresSubscription: true,
      },
      { status: 402 } // 402 Payment Required
    );
  }

  return null; // Allow the request to proceed
}

/**
 * Check if a user can access Portfolio Mode (landlord/agent capabilities).
 *
 * Rules:
 * - Admins are always allowed.
 * - Otherwise requires a current homeowner subscription.
 */
export async function checkPortfolioModeAccess(
  userId: string
): Promise<PortfolioModeCheckResult> {
  try {
    const { data: profile, error } = await serverSupabase
      .from('profiles')
      .select('id, role, subscription_status')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      logger.error('Error checking portfolio mode access', {
        service: 'subscription-check',
        userId,
        error: error.message,
      });

      return {
        allowed: false,
        requiresSubscription: true,
        subscriptionStatus: 'unknown',
        reasonCode: 'internal_error',
        message: 'Unable to verify subscription status for portfolio access.',
      };
    }

    if (!profile) {
      return {
        allowed: false,
        requiresSubscription: true,
        subscriptionStatus: 'none',
        reasonCode: 'no_profile',
        message: 'Profile not found.',
      };
    }

    if (profile.role === 'admin') {
      return {
        allowed: true,
        requiresSubscription: false,
        subscriptionStatus: String(profile.subscription_status || 'active'),
        earlyAccessEligible: false,
      };
    }

    const earlyAccess = await getEarlyAccessEntitlement(userId);
    if (
      earlyAccess.eligible &&
      earlyAccess.role === profile.role &&
      profile.role === 'homeowner'
    ) {
      return {
        allowed: true,
        requiresSubscription: false,
        subscriptionStatus: 'early_access',
        earlyAccessEligible: true,
        message: 'Early access unlocked: full premium features.',
      };
    }

    // The profile also carries legacy signup flags and cannot prove access.
    const { data: subscription, error: billingError } = await serverSupabase
      .from('homeowner_subscriptions')
      .select('status,current_period_end')
      .eq('homeowner_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (billingError) throw billingError;
    const subscriptionStatus = String(subscription?.status || 'none');

    if (
      profile.role === 'homeowner' &&
      hasCurrentPlan(subscriptionStatus, subscription?.current_period_end)
    ) {
      return {
        allowed: true,
        requiresSubscription: false,
        subscriptionStatus,
        earlyAccessEligible: false,
      };
    }

    return {
      allowed: false,
      requiresSubscription: true,
      subscriptionStatus,
      earlyAccessEligible: false,
      reasonCode: 'missing_subscription',
      message: 'Portfolio mode requires an active plan or trial.',
    };
  } catch (err) {
    logger.error('Unexpected error checking portfolio mode access', {
      service: 'subscription-check',
      userId,
      error: err instanceof Error ? err.message : String(err),
    });

    return {
      allowed: false,
      requiresSubscription: true,
      subscriptionStatus: 'unknown',
      earlyAccessEligible: false,
      reasonCode: 'internal_error',
      message: 'Unable to verify portfolio mode access.',
    };
  }
}

/**
 * Middleware helper to block Portfolio Mode actions when the user lacks entitlement.
 */
export async function requirePortfolioModeSubscription(
  _request: NextRequest,
  authenticatedUserId: string,
  scope?: AgencyScope
): Promise<NextResponse | null> {
  // The caller is a withApiHandler route that has already authenticated
  // either the browser session or the native bearer token.
  if (!authenticatedUserId) {
    return NextResponse.json(
      { error: 'Authentication required' },
      { status: 401 }
    );
  }

  // Keep the shared check distinct from personal entitlements. In particular,
  // query parameters cannot grant access to an unscoped personal request.
  if (scope) {
    if (await hasAgencyAccess(authenticatedUserId, scope)) return null;
    return NextResponse.json(
      {
        error: 'Agency workspace access required',
        message: 'Ask the workspace owner to check their Agency plan.',
        feature: 'agency_workspace',
        requiresSubscription: true,
      },
      { status: 402, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
  const access = await checkPortfolioModeAccess(authenticatedUserId);
  if (access.allowed) {
    return null;
  }

  logger.warn('Portfolio mode action blocked due to subscription requirement', {
    service: 'subscription-check',
    userId: authenticatedUserId,
    reasonCode: access.reasonCode,
    subscriptionStatus: access.subscriptionStatus,
  });

  return NextResponse.json(
    {
      error: 'Portfolio subscription required',
      message: access.message || 'Upgrade required to access portfolio mode.',
      requiresSubscription: true,
      feature: 'portfolio_mode',
      subscriptionStatus: access.subscriptionStatus,
    },
    { status: 402 }
  );
}

/**
 * Check if contractor can perform an action based on subscription limits
 */
export async function checkSubscriptionLimits(
  contractorId: string,
  action: 'post_job' | 'submit_bid' | 'view_analytics' | 'use_api'
): Promise<{ allowed: boolean; reason?: string }> {
  try {
    const earlyAccess = await getEarlyAccessEntitlement(contractorId);
    if (earlyAccess.eligible && earlyAccess.role === 'contractor') {
      return { allowed: true };
    }

    const subscription =
      await SubscriptionService.getContractorSubscription(contractorId);
    const current =
      subscription &&
      hasCurrentPlan(subscription.status, subscription.currentPeriodEnd);
    const features = current ? subscription.features : null;
    const planType: SubscriptionPlan = current
      ? subscription.planType
      : 'basic';

    switch (action) {
      case 'post_job':
        if (!features || !subscription) {
          return { allowed: false, reason: 'No active subscription found' };
        }
        if (features.maxJobs !== null) {
          const { serverSupabase } = await import('@/lib/api/supabaseServer');
          const { count } = await serverSupabase
            .from('jobs')
            .select('*', { count: 'exact', head: true })
            .eq('contractor_id', contractorId);

          if (count !== null && count >= features.maxJobs) {
            return {
              allowed: false,
              reason: `You have reached your plan limit of ${features.maxJobs} jobs. Please upgrade to continue.`,
            };
          }
        }
        break;

      case 'view_analytics':
        if (!features || !subscription) {
          return { allowed: false, reason: 'No active subscription found' };
        }
        if (!features.advancedAnalytics) {
          return {
            allowed: false,
            reason:
              'Advanced analytics requires a Professional or Enterprise plan.',
          };
        }
        break;

      case 'use_api':
        if (!features || !subscription) {
          return { allowed: false, reason: 'No active subscription found' };
        }
        if (!features.apiAccess) {
          return {
            allowed: false,
            reason: 'API access requires an Enterprise plan.',
          };
        }
        break;

      case 'submit_bid': {
        const limit = getFeatureLimit(
          'CONTRACTOR_BID_LIMIT',
          'contractor',
          planType
        );
        if (limit === 'unlimited') {
          break;
        }
        // Fail OPEN on an unresolvable/nonsensical limit (unknown plan tier,
        // missing feature config → getFeatureLimit returns `false`). The old
        // `: 0` fallback failed CLOSED — `count >= 0` is always true, so ANY
        // planType outside the known tiers blocked all bidding with a "limit of
        // 0 bids" message. Allowing here matches this function's posture
        // everywhere else (the count-query error branch and the outer catch
        // both allow).
        if (typeof limit !== 'number' || limit <= 0) {
          logger.warn('Unresolvable bid limit — allowing (fail-open)', {
            service: 'subscription-check',
            contractorId,
            planType,
            limit,
          });
          break;
        }
        const numericLimit = limit;
        const { serverSupabase } = await import('@/lib/api/supabaseServer');
        const now = new Date();
        const startOfMonth = new Date(
          now.getFullYear(),
          now.getMonth(),
          1
        ).toISOString();
        const endOfMonth = new Date(
          now.getFullYear(),
          now.getMonth() + 1,
          0,
          23,
          59,
          59,
          999
        ).toISOString();
        const { count, error } = await serverSupabase
          .from('bids')
          .select('*', { count: 'exact', head: true })
          .eq('contractor_id', contractorId)
          .gte('created_at', startOfMonth)
          .lte('created_at', endOfMonth);

        if (error) {
          logger.warn('Failed to count bids for limit check', {
            service: 'subscription-check',
            contractorId,
            error: error.message,
          });
          break;
        }
        if (count !== null && count >= numericLimit) {
          return {
            allowed: false,
            reason: `You have reached your plan limit of ${numericLimit} bids per month. Upgrade to submit more bids.`,
          };
        }
        break;
      }
    }

    return { allowed: true };
  } catch (err) {
    logger.error('Error checking subscription limits', {
      service: 'subscription-check',
      contractorId,
      action,
      error: err instanceof Error ? err.message : String(err),
    });

    return { allowed: true };
  }
}
