/**
 * Escrow auto-release notification helper.
 *
 * Extracted from EscrowAutoReleaseService to keep that file under the 500-line
 * pre-commit limit. Pure function — no class state, no stripe dependency.
 *
 * Audit 2026-04-16 P1 #7 (Event 10): 7-day auto-release was silent before;
 * both contractor and homeowner now receive push + email + in-app via
 * NotificationService.
 */

import { logger } from '@mintenance/shared';
import { NotificationService } from '@/lib/services/notifications/NotificationService';
import { contractorPaymentHref } from '@/lib/contractor/payment-links';
import type { releaseBasis } from './approval-evidence';

export interface AutoReleaseNotifyContext {
  escrowId: string;
  jobId: string;
  jobTitle: string;
  contractorId: string;
  homeownerId: string;
  contractorAmount: number;
  mode: 'direct' | 'accumulated';
  basis?: ReturnType<typeof releaseBasis>;
}

/**
 * Fire-and-forget notification fan-out. Failures are swallowed; the transfer
 * has already been committed to Stripe and the DB, so a failed notification
 * MUST NOT cause a rollback.
 */
export async function notifyAutoRelease(
  ctx: AutoReleaseNotifyContext
): Promise<void> {
  try {
    const amount = `\u00a3${Number(ctx.contractorAmount).toLocaleString()}`;
    const jobTitle = ctx.jobTitle || 'your job';
    const reason = ctx.basis ?? 'release_checks';
    const explanation = {
      inspection_48h: 'after payer approval and the 48-hour cooling-off period',
      inspection: 'after payer approval',
      auto_release_7day: 'after the 7-day review window and evidence checks',
      release_checks: 'after release checks were completed',
    }[reason];
    const destination =
      ctx.mode === 'accumulated' ? 'payout balance' : 'Stripe account';
    const contractorMessage = `${amount} for "${jobTitle}" has been released to your ${destination} ${explanation}.`;

    await Promise.allSettled([
      NotificationService.createNotification({
        userId: ctx.contractorId,
        type: 'escrow_auto_released',
        title: 'Payment Released',
        message: contractorMessage,
        actionUrl: contractorPaymentHref(ctx.escrowId),
        metadata: {
          jobId: ctx.jobId,
          escrowId: ctx.escrowId,
          reason,
        },
      }),
      NotificationService.createNotification({
        userId: ctx.homeownerId,
        type: 'escrow_auto_released',
        title: 'Payment Released',
        message: `Payment for "${jobTitle}" was released to the contractor ${explanation}.`,
        actionUrl: `/jobs/${ctx.jobId}`,
        metadata: {
          jobId: ctx.jobId,
          escrowId: ctx.escrowId,
          reason,
        },
      }),
    ]);
  } catch (err) {
    logger.warn('Failed to send auto-release notifications (non-fatal)', {
      service: 'EscrowAutoReleaseService',
      escrowId: ctx.escrowId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
