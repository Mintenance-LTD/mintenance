import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import type { HomeownerSubscriptionTier } from '@/lib/feature-access-config';

import { hasCurrentPlan } from './entitlement';
import { InternalServerError } from '@/lib/errors/api-error';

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
      .select('role,deleted_at')
      .eq('id', userId)
      .single();
    if (profileError || !profile)
      throw new Error('Could not verify the founding member role');
    const role = profile.deleted_at ? null : profile.role;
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
  return (await getHomeownerPlan(userId)).tier;
}

/** The same owner entitlement drives web feature labels and server permissions. */
export async function getHomeownerPlan(userId: string): Promise<{
  tier: HomeownerSubscriptionTier;
  status: string;
  currentPeriodEnd: string | null;
  earlyAccess: boolean;
}> {
  const [profile, grant] = await Promise.all([
    serverSupabase
      .from('profiles')
      .select('role,deleted_at')
      .eq('id', userId)
      .maybeSingle(),
    serverSupabase
      .from('early_access_grants')
      .select('role')
      .eq('user_id', userId)
      .eq('grant_type', 'max_subscription_features')
      .maybeSingle(),
  ]);
  if (profile.error || grant.error)
    throw new InternalServerError('Unable to verify the property owner’s plan');
  if (profile.data?.role !== 'homeowner' || profile.data.deleted_at)
    return {
      tier: 'free',
      status: 'free',
      currentPeriodEnd: null,
      earlyAccess: false,
    };
  if (grant.data?.role === 'homeowner' || grant.data?.role === 'contractor')
    return {
      tier: 'agency',
      status: 'active',
      currentPeriodEnd: null,
      earlyAccess: true,
    };

  // Match sync_homeowner_subscription. Filtering for active rows before
  // choosing the newest one could revive an older plan after cancellation.
  const { data: sub, error } = await serverSupabase
    .from('homeowner_subscriptions')
    .select('plan_type,status,current_period_end')
    .eq('homeowner_id', userId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error)
    throw new InternalServerError('Unable to verify the property owner’s plan');
  const active = sub && hasCurrentPlan(sub.status, sub.current_period_end);
  return {
    tier:
      active && (sub.plan_type === 'agency' || sub.plan_type === 'landlord')
        ? sub.plan_type
        : 'free',
    status:
      !active && (sub?.status === 'trial' || sub?.status === 'active')
        ? 'expired'
        : (sub?.status ?? 'free'),
    currentPeriodEnd: sub?.current_period_end ?? null,
    earlyAccess: false,
  };
}
