import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import type { HomeownerSubscriptionTier } from '@/lib/feature-access-config';

import { hasCurrentPlan } from './entitlement';

type EligibleRole = 'homeowner' | 'contractor';

interface EarlyAccessResult {
  eligible: boolean;
  role: EligibleRole | null;
  cohortLimit: number | null;
  reason:
    | 'eligible'
    | 'not_in_cohort'
    | 'role_not_supported'
    | 'profile_not_found'
    | 'disabled'
    | 'error';
}

/** Enrollment can close without revoking previously awarded benefits. */
export async function getEarlyAccessEntitlement(
  userId: string
): Promise<EarlyAccessResult> {
  try {
    const { data: grant, error: grantError } = await serverSupabase
      .from('early_access_grants')
      .select('user_id, role')
      .eq('user_id', userId)
      .eq('grant_type', 'max_subscription_features')
      .maybeSingle();

    if (grantError) {
      logger.error('Failed to read early access grant', {
        service: 'early-access',
        userId,
        error: grantError.message,
      });
      return {
        eligible: false,
        role: null,
        cohortLimit: null,
        reason: 'error',
      };
    }

    if (!grant) {
      return {
        eligible: false,
        role: null,
        cohortLimit: null,
        reason: 'not_in_cohort',
      };
    }

    if (grant.role !== 'homeowner' && grant.role !== 'contractor') {
      return {
        eligible: false,
        role: null,
        cohortLimit: null,
        reason: 'role_not_supported',
      };
    }

    // Founding membership belongs to the account. Preserve the original
    // award record when a homeowner becomes a contractor or vice versa.
    const { data: profile, error: profileError } = await serverSupabase
      .from('profiles')
      .select('role')
      .eq('id', userId)
      .single();
    if (profileError || !profile)
      throw new Error('Could not verify the founding member role');
    const role = profile.role;
    if (role !== 'homeowner' && role !== 'contractor') {
      return {
        eligible: false,
        role: null,
        cohortLimit: null,
        reason: 'role_not_supported',
      };
    }

    return {
      eligible: true,
      role,
      cohortLimit: null,
      reason: 'eligible',
    };
  } catch (err) {
    logger.error('Unexpected early access check error', {
      service: 'early-access',
      userId,
      error: err instanceof Error ? err.message : String(err),
    });
    return { eligible: false, role: null, cohortLimit: null, reason: 'error' };
  }
}

/**
 * Resolve the effective homeowner subscription tier, checking early access first.
 * Use this instead of querying homeowner_subscriptions directly.
 */
export async function getEffectiveHomeownerTier(
  userId: string
): Promise<HomeownerSubscriptionTier> {
  const earlyAccess = await getEarlyAccessEntitlement(userId);

  if (earlyAccess.eligible && earlyAccess.role === 'homeowner') {
    return 'agency';
  }

  const { data: sub } = await serverSupabase
    .from('homeowner_subscriptions')
    .select('plan_type,status,current_period_end')
    .eq('homeowner_id', userId)
    .in('status', ['active', 'trial'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  return sub && hasCurrentPlan(sub.status, sub.current_period_end)
    ? (sub.plan_type as HomeownerSubscriptionTier)
    : 'free';
}
