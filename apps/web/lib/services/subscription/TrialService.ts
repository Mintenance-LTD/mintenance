import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { subscriptionTrial } from '@/lib/subscription/entitlement';

export interface TrialStatus {
  daysRemaining: number;
  isTrialActive: boolean;
  trialStartedAt: Date | null;
  trialEndsAt: Date | null;
  requiresSubscription: boolean;
}

interface TrialWarning {
  daysRemaining: number;
  level: 'info' | 'warning' | 'urgent';
  message: string;
}

/**
 * Service for managing contractor trial periods
 */
export class TrialService {
  /** Read the same subscription period as access and billing. */
  static async getTrialStatus(
    contractorId: string
  ): Promise<TrialStatus | null> {
    try {
      const { data, error } = await serverSupabase
        .from('contractor_subscriptions')
        .select('status,current_period_start,current_period_end')
        .eq('contractor_id', contractorId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data
        ? subscriptionTrial(
            data.status,
            data.current_period_start,
            data.current_period_end
          )
        : null;
    } catch (error) {
      logger.error('Failed to read subscription trial', {
        service: 'TrialService',
        contractorId,
        error,
      });
      return null;
    }
  }

  /**
   * Get trial expiration warnings
   */
  static getTrialWarnings(daysRemaining: number): TrialWarning | null {
    if (daysRemaining <= 0) {
      return {
        daysRemaining: 0,
        level: 'urgent',
        message:
          'Your trial has ended. Check your subscription settings for the current plan.',
      };
    }

    if (daysRemaining <= 1) {
      return {
        daysRemaining,
        level: 'urgent',
        message: `Your trial expires in ${daysRemaining} day. Check your renewal in subscription settings.`,
      };
    }

    if (daysRemaining <= 3) {
      return {
        daysRemaining,
        level: 'warning',
        message: `Your trial expires in ${daysRemaining} days. Check your renewal in subscription settings.`,
      };
    }

    if (daysRemaining <= 7) {
      return {
        daysRemaining,
        level: 'info',
        message: `Your trial expires in ${daysRemaining} days. Check your renewal in subscription settings.`,
      };
    }

    return null;
  }

  /**
   * Check if trial is expiring soon (within specified days)
   */
  static isTrialExpiringSoon(
    daysRemaining: number,
    thresholdDays: number = 7
  ): boolean {
    return daysRemaining > 0 && daysRemaining <= thresholdDays;
  }

  /**
   * Get days until trial expiration
   */
  static getDaysUntilExpiration(trialEndsAt: Date | null): number {
    if (!trialEndsAt) {
      return 0;
    }

    const now = new Date();
    const diffMs = trialEndsAt.getTime() - now.getTime();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    return Math.max(0, diffDays);
  }

  /**
   * Check if contractor should see upgrade prompt
   */
  static shouldShowUpgradePrompt(daysRemaining: number): boolean {
    // Show upgrade prompt when 7 days or less remaining
    return daysRemaining <= 7;
  }
}
