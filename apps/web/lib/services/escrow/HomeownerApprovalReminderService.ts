/**
 * Homeowner Approval Reminder Service
 *
 * Extracted from cron/homeowner-approval-reminders route handler.
 * Sends reminders to homeowners with pending job completion approvals,
 * and auto-approves when the auto-approval window has passed.
 */

import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { HomeownerApprovalService } from './HomeownerApprovalService';
import {
  EXCLUDE_CONFIRMED_OWNER_TESTS,
  isConfirmedOwnerTest,
} from './owner-test-exclusion';
import { NotificationService } from '@/lib/services/notifications/NotificationService';

const REMINDER_THRESHOLD_DAYS = 3;

interface ReminderResults {
  checked: number;
  remindersSent: number;
  autoApproved: number;
  manualReviews: number;
  errors: number;
}

interface ReminderJob {
  id: string;
  homeowner_id: string;
  payer_user_id: string | null;
  title: string;
}

interface EscrowForReminder {
  id: string;
  job_id: string;
  metadata: unknown;
  auto_approval_date: string | null;
  homeowner_approval: boolean;
  jobs: ReminderJob | ReminderJob[];
}

// Helper to normalize Supabase join (can return object or array)
const getJob = (jobs: ReminderJob | ReminderJob[] | undefined) => {
  if (!jobs) return undefined;
  return Array.isArray(jobs) ? jobs[0] : jobs;
};

export class HomeownerApprovalReminderService {
  /**
   * Process all pending approval reminders.
   * - Sends reminders for escrows approaching auto-approval date
   * - Auto-approves escrows past the auto-approval date
   */
  static async processPendingApprovalReminders(): Promise<ReminderResults> {
    const results: ReminderResults = {
      checked: 0,
      remindersSent: 0,
      autoApproved: 0,
      manualReviews: 0,
      errors: 0,
    };

    const now = new Date();

    // Keyset pagination is stable when this worker advances a row out of the batch.
    let cursor: string | undefined;
    const horizon = new Date(
      now.getTime() + REMINDER_THRESHOLD_DAYS * 86400000
    );
    do {
      let query = serverSupabase
        .from('escrow_transactions')
        .select(
          `
        id,
        job_id,
        metadata,
        auto_approval_date,
        homeowner_approval,
        jobs!inner (
          id,
          homeowner_id,
          payer_user_id,
          title
        )
      `
        )
        .in('status', ['held', 'awaiting_homeowner_approval'])
        .eq('jobs.status', 'completed')
        .eq('auto_release_enabled', true)
        .or(EXCLUDE_CONFIRMED_OWNER_TESTS)
        .or(
          'admin_hold_status.is.null,admin_hold_status.in.(none,admin_approved)'
        )
        .is('evidence_review_ticket_id', null)
        .eq('homeowner_approval', false)
        .lte('auto_approval_date', horizon.toISOString())
        .order('id')
        .limit(100);
      if (cursor) query = query.gt('id', cursor);
      const { data: escrows, error } = await query;

      if (error) {
        logger.error('Failed to fetch escrows for approval reminders', {
          service: 'HomeownerApprovalReminderService',
          error: error.message,
        });
        throw new Error(`Failed to fetch pending approvals: ${error.message}`);
      }

      if (!escrows || escrows.length === 0) {
        return results;
      }

      cursor =
        escrows.length === 100 ? escrows[escrows.length - 1].id : undefined;
      for (const escrow of escrows as unknown as EscrowForReminder[]) {
        if (isConfirmedOwnerTest(escrow.metadata)) continue;
        results.checked++;
        const job = getJob(escrow.jobs);
        if (!job) continue;

        try {
          const autoApprovalDate = escrow.auto_approval_date
            ? new Date(escrow.auto_approval_date)
            : null;

          if (!autoApprovalDate) continue;

          const daysUntilAutoApproval = Math.ceil(
            (autoApprovalDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
          );

          if (daysUntilAutoApproval <= 0) {
            // Auto-approval window has passed — trigger auto-approval
            try {
              if (
                !(await HomeownerApprovalService.processAutoApproval(escrow.id))
              ) {
                // The transaction rechecks the completion, deadline, approval,
                // disputes and holds. Concurrent workers share one review case.
                const { data, error } = await serverSupabase.rpc(
                  'queue_completion_evidence_review',
                  {
                    p_escrow: escrow.id,
                  }
                );
                if (error) throw error;
                if (data === true) results.manualReviews++;
                continue;
              }
              results.autoApproved++;
              logger.info('Escrow auto-approved', {
                service: 'HomeownerApprovalReminderService',
                escrowId: escrow.id,
                jobId: job.id,
              });
            } catch (approvalError) {
              logger.error('Failed to auto-approve escrow', approvalError, {
                service: 'HomeownerApprovalReminderService',
                escrowId: escrow.id,
              });
              results.errors++;
            }
          } else if (daysUntilAutoApproval <= REMINDER_THRESHOLD_DAYS) {
            // Approaching auto-approval — send reminder
            try {
              const notification = await NotificationService.createNotification(
                {
                  userId: job.payer_user_id ?? job.homeowner_id,
                  title: 'Approval Reminder',
                  message: `Review "${job.title}" within ${daysUntilAutoApproval} day${daysUntilAutoApproval !== 1 ? 's' : ''}. After that, automatic approval depends on evidence and payment checks.`,
                  type: 'approval_reminder',
                  actionUrl: `/jobs/${job.id}`,
                  metadata: {
                    escrowId: escrow.id,
                    jobId: job.id,
                    daysUntilAutoApproval,
                    autoApprovalDate: autoApprovalDate.toISOString(),
                  },
                }
              );
              if (notification) results.remindersSent++;
              else results.errors++;
            } catch (notifError) {
              logger.error('Failed to send approval reminder', notifError, {
                service: 'HomeownerApprovalReminderService',
                escrowId: escrow.id,
              });
              results.errors++;
            }
          }
        } catch (error) {
          logger.error('Error processing escrow approval reminder', error, {
            service: 'HomeownerApprovalReminderService',
            escrowId: escrow.id,
          });
          results.errors++;
        }
      }
    } while (cursor);
    return results;
  }
}
