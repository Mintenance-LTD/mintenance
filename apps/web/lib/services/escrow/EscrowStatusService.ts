import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { NotFoundError } from '@/lib/errors/api-error';
import { formatUKSchedule } from '@/lib/scheduling/uk-date-time';
import { hasPayerInspection } from './approval-evidence';

interface EscrowStatus {
  status: string;
  blockingReasons: string[];
  nextAction: string | null;
  estimatedReleaseDate: Date | null;
  canRelease: boolean;
  adminHoldStatus: string;
  homeownerApproval: boolean;
  photoVerificationStatus: string | null;
  coolingOffEndsAt: Date | null;
  autoApprovalDate: Date | null;
}

/**
 * Service for real-time escrow status tracking and blocking reasons
 */
export class EscrowStatusService {
  /**
   * Authorize a caller to read an escrow. Only the payer, the payee, or an
   * admin may view escrow status/timeline. Throws NotFoundError (not 403) so
   * the route does not confirm whether an escrow id exists to non-parties.
   *
   * These read routes use the service-role client and previously looked up
   * escrows by id alone, so any authenticated user could read any escrow's
   * status + release timeline (IDOR). Sibling write routes already gate on
   * participant identity; this closes the read-side gap.
   */
  static async assertCanView(
    escrowId: string,
    userId: string,
    role: string | undefined
  ): Promise<void> {
    if (role === 'admin') return;

    const { data: escrow, error } = await serverSupabase
      .from('escrow_transactions')
      .select('id, payer_id, payee_id')
      .eq('id', escrowId)
      .single();

    if (error || !escrow) {
      throw new NotFoundError('Escrow not found');
    }

    if (escrow.payer_id !== userId && escrow.payee_id !== userId) {
      logger.warn('Cross-tenant escrow read blocked', {
        service: 'EscrowStatusService',
        escrowId,
        callerId: userId,
        callerRole: role ?? 'unknown',
      });
      throw new NotFoundError('Escrow not found');
    }
  }

  /**
   * Get current status of an escrow transaction
   */
  static async getCurrentStatus(escrowId: string): Promise<EscrowStatus> {
    try {
      const { data: escrow, error } = await serverSupabase
        .from('escrow_transactions')
        .select(
          `
          id,
          status,
          admin_hold_status,
          homeowner_approval,
          release_reason,
          homeowner_inspection_completed,
          photo_verification_status,
          cooling_off_ends_at,
          auto_approval_date,
          job_id, auto_release_date, risk_hold_extended, risk_hold_reason,
          release_blocked_reason
        `
        )
        .eq('id', escrowId)
        .single();

      if (error || !escrow) {
        throw new Error('Escrow not found');
      }

      const blockingReasons = await this.getBlockingReasons(escrowId);
      const estimatedReleaseDate = await this.getEstimatedReleaseDate(escrowId);
      const canRelease =
        blockingReasons.length === 0 && escrow.status === 'held';

      return {
        status: escrow.status,
        blockingReasons,
        nextAction: this.determineNextAction(escrow, blockingReasons),
        estimatedReleaseDate,
        canRelease,
        adminHoldStatus: escrow.admin_hold_status || 'none',
        homeownerApproval: escrow.homeowner_approval || false,
        photoVerificationStatus: escrow.photo_verification_status,
        coolingOffEndsAt: escrow.cooling_off_ends_at
          ? new Date(escrow.cooling_off_ends_at)
          : null,
        autoApprovalDate: escrow.auto_approval_date
          ? new Date(escrow.auto_approval_date)
          : null,
      };
    } catch (error) {
      logger.error('Error getting escrow status', error, {
        service: 'EscrowStatusService',
        escrowId,
      });
      throw error;
    }
  }

  /**
   * Get blocking reasons for escrow release
   */
  static async getBlockingReasons(escrowId: string): Promise<string[]> {
    try {
      const { data: escrow, error } = await serverSupabase
        .from('escrow_transactions')
        .select(
          `
          id,
          status,
          admin_hold_status,
          homeowner_approval,
          release_reason,
          homeowner_inspection_completed,
          photo_verification_status,
          payer_id, homeowner_approval_at, approval_source, approval_actor_id,
          evidence_review_ticket_id, photo_verification_score,
          photo_quality_passed,
          geolocation_verified,
          timestamp_verified,
          cooling_off_ends_at,
          auto_approval_date,
          job_id, auto_release_date, risk_hold_extended, risk_hold_reason,
          release_blocked_reason
        `
        )
        .eq('id', escrowId)
        .single();

      if (error || !escrow) {
        return ['Escrow not found'];
      }

      const reasons: string[] = [];

      // Check admin hold
      if (
        escrow.admin_hold_status === 'admin_hold' ||
        escrow.admin_hold_status === 'pending_review'
      ) {
        reasons.push('Admin review pending');
      }

      if (
        escrow.admin_hold_status === 'admin_hold' &&
        escrow.release_blocked_reason
      ) {
        reasons.push(escrow.release_blocked_reason);
      }

      // Check homeowner approval
      if (!escrow.homeowner_approval) {
        reasons.push(
          escrow.evidence_review_ticket_id
            ? 'Completion evidence is with support for review'
            : 'Waiting for homeowner approval'
        );
      }

      // Human inspection satisfies the photo gate, matching automatic release.
      const explicitApproval = hasPayerInspection(escrow);
      if (!explicitApproval) {
        // Check photo verification
        if (
          escrow.photo_verification_status !== 'verified' ||
          !(
            escrow.photo_verification_score >= 0.7 &&
            escrow.photo_verification_score <= 1
          )
        ) {
          reasons.push('Photo verification pending or failed');
        }

        if (!escrow.photo_quality_passed) {
          reasons.push('Photo quality check failed');
        }

        if (!escrow.geolocation_verified) {
          reasons.push('Geolocation verification pending');
        }

        if (!escrow.timestamp_verified) {
          reasons.push('Timestamp verification pending');
        }
      }

      // Check cooling-off period
      if (escrow.cooling_off_ends_at) {
        const coolingOffEnds = new Date(escrow.cooling_off_ends_at);
        if (coolingOffEnds > new Date()) {
          reasons.push(
            `Cooling-off period ends ${coolingOffEnds.toLocaleString()}`
          );
        }
      }

      // Check status
      if (
        escrow.status !== 'held' &&
        escrow.status !== 'awaiting_homeowner_approval'
      ) {
        reasons.push(`Escrow status is ${escrow.status}`);
      }

      if (escrow.job_id) {
        const { count, error: disputeError } = await serverSupabase
          .from('disputes')
          .select('id', { count: 'exact', head: true })
          .eq('job_id', escrow.job_id)
          .in('status', ['open', 'pending', 'under_review']);
        if (disputeError) reasons.push('Unable to verify dispute status');
        else if ((count ?? 0) > 0)
          reasons.push('An active dispute must be resolved');
      }
      if (
        escrow.auto_release_date &&
        new Date(escrow.auto_release_date) > new Date()
      ) {
        reasons.push(
          `Release eligibility begins ${formatUKSchedule(escrow.auto_release_date)} (UK time)`
        );
      }
      if (
        escrow.risk_hold_extended &&
        escrow.risk_hold_reason &&
        escrow.auto_release_date &&
        new Date(escrow.auto_release_date) > new Date()
      )
        reasons.push(escrow.risk_hold_reason);
      if (!explicitApproval)
        reasons.push(
          'Automatic approval remains subject to contractor trust and payment risk checks'
        );
      return reasons;
    } catch (error) {
      logger.error('Error getting blocking reasons', error, {
        service: 'EscrowStatusService',
        escrowId,
      });
      return ['Error checking status'];
    }
  }

  /**
   * Get estimated release date
   */
  static async getEstimatedReleaseDate(escrowId: string): Promise<Date | null> {
    try {
      const { data: escrow, error } = await serverSupabase
        .from('escrow_transactions')
        .select(
          `
          id,
          auto_release_date,
          cooling_off_ends_at,
          auto_approval_date,
          admin_hold_status,
          homeowner_approval,
          risk_hold_extended
        `
        )
        .eq('id', escrowId)
        .single();

      if (error || !escrow) {
        return null;
      }

      // If admin hold, no estimated date
      if (
        ['admin_hold', 'pending_review'].includes(escrow.admin_hold_status) ||
        escrow.risk_hold_extended
      ) {
        return null;
      }

      // Approval supersedes the automatic review deadline, not the release holds.
      const dates: Date[] = [];

      if (escrow.auto_release_date) {
        dates.push(new Date(escrow.auto_release_date));
      }

      if (escrow.cooling_off_ends_at) {
        dates.push(new Date(escrow.cooling_off_ends_at));
      }

      if (!escrow.homeowner_approval && escrow.auto_approval_date) {
        dates.push(new Date(escrow.auto_approval_date));
      }

      if (
        dates.length === 0 ||
        dates.some((date) => !Number.isFinite(date.getTime()))
      ) {
        return null;
      }

      return new Date(Math.max(...dates.map((d) => d.getTime())));
    } catch (error) {
      logger.error('Error getting estimated release date', error, {
        service: 'EscrowStatusService',
        escrowId,
      });
      return null;
    }
  }

  /**
   * Update status log
   */
  static async updateStatusLog(
    escrowId: string,
    status: string,
    reason: string
  ): Promise<void> {
    try {
      const estimatedReleaseDate = await this.getEstimatedReleaseDate(escrowId);

      await serverSupabase.from('escrow_release_status_log').insert({
        escrow_transaction_id: escrowId,
        status,
        blocking_reason: reason,
        next_action: this.determineNextActionFromStatus(status),
        estimated_release_date: estimatedReleaseDate?.toISOString() || null,
        created_at: new Date().toISOString(),
      });
    } catch (error) {
      logger.error('Error updating status log', error, {
        service: 'EscrowStatusService',
        escrowId,
        status,
      });
    }
  }

  /**
   * Determine next action based on escrow state
   */
  private static determineNextAction(
    escrow: {
      admin_hold_status?: string;
      homeowner_approval?: boolean;
      photo_verification_status?: string;
      cooling_off_ends_at?: string;
    },
    blockingReasons: string[]
  ): string | null {
    if (blockingReasons.length === 0) {
      return 'Ready for release';
    }

    if (escrow.admin_hold_status === 'admin_hold') {
      return 'Waiting for admin approval';
    }

    if (!escrow.homeowner_approval) {
      return 'Waiting for homeowner approval';
    }

    if (
      blockingReasons.some((reason) => reason.startsWith('Photo verification'))
    ) {
      return 'Waiting for photo verification';
    }

    if (
      escrow.cooling_off_ends_at &&
      new Date(escrow.cooling_off_ends_at) > new Date()
    ) {
      return 'Cooling-off period active';
    }

    return blockingReasons[0] || 'Unknown';
  }

  /**
   * Determine next action from status
   */
  private static determineNextActionFromStatus(status: string): string {
    const actionMap: Record<string, string> = {
      admin_hold: 'Waiting for admin review',
      admin_review: 'Admin reviewing escrow',
      awaiting_homeowner_approval: 'Waiting for homeowner approval',
      cooling_off: 'Cooling-off period active',
      held: 'Ready for release',
      released: 'Released',
      completed: 'Completed',
    };

    return actionMap[status] || 'Processing';
  }
}
