import { contractorStartHref } from '@/lib/contractor/payment-links';
import { applyPaymentIntentState } from './payment-state-transition';
import {
  getEscrowCashRequirement,
  reconcileReservedFundingIntent,
} from '@/lib/services/payment/PaymentFundingService';
/**
 * PaymentIntent webhook handlers.
 *
 * Extracted from `payment-handlers.ts` (2026-05-13) so the file
 * splits along the existing per-event boundary used elsewhere in
 * `stripe-webhook/`.
 *
 *   - payment_intent.succeeded         → handlePaymentIntentSucceeded
 *                                        (short-circuits to tip handler
 *                                        when metadata.type === 'job_tip')
 *   - payment_intent.payment_failed    → handlePaymentIntentFailed
 *   - payment_intent.canceled          → handlePaymentIntentCanceled
 *   - payment_intent.requires_action   → handlePaymentIntentRequiresAction
 */

import Stripe from 'stripe';
import { logger } from '@mintenance/shared';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { isValidUUID, type SendNotificationFn } from './webhook-helpers';
import { handleTipPaymentSucceeded } from './tip-payment-handler';
import { reconcileInvoicePayment } from './invoice-payment-reconciliation';

/**
 * Out-of-order guard (audit 2026-07-27): payment_intent.payment_failed /
 * payment_intent.canceled may be delivered late or replayed by Stripe. Once an
 * escrow has progressed to 'held' or beyond, a stale failure/cancellation
 * event must NOT rewrite it — previously these handlers updated by
 * payment_intent_id unconditionally, so a delayed `canceled` could flip a
 * funded (or even released) escrow into 'canceled', silently detaching real
 * money from its state machine. Only pre-money states may transition.
 * (handlePaymentIntentSucceeded has carried the mirror-image guard —
 * TERMINAL_OR_RELEASING — since earlier.)
 */
export const PRE_MONEY_STATUSES = [
  'pending',
  'failed',
  'canceled',
  'cancelled',
];

/**
 * Look up the escrow for a payment intent and decide whether a
 * failure/cancellation event may apply. Returns the row when the transition
 * is allowed, null when there is no row, and 'blocked' when the row exists
 * but has progressed past a pre-money state.
 */
export async function lookupEscrowForTerminalEvent(
  paymentIntentId: string,
  eventLabel: string
): Promise<
  | { id: string; job_id: string | null; payer_id: string | null }
  | null
  | 'blocked'
> {
  const { data: existing, error } = await serverSupabase
    .from('escrow_transactions')
    .select('id, job_id, payer_id, status')
    .eq('payment_intent_id', paymentIntentId)
    .maybeSingle();

  if (error) {
    logger.error('Failed to look up escrow transaction', error, {
      service: 'stripe-webhook',
      paymentIntentId,
      event: eventLabel,
    });
    // A lookup failure is distinct from a missing escrow. Callers must not
    // fall back to metadata-driven mutations while the authoritative state
    // is unknown.
    throw new Error('Failed to look up escrow for terminal payment event');
  }
  if (!existing) return null;
  if (!PRE_MONEY_STATUSES.includes(existing.status)) {
    logger.warn(
      `Ignoring ${eventLabel} for escrow already past pending (out-of-order guard)`,
      {
        service: 'stripe-webhook',
        paymentIntentId,
        escrowId: existing.id,
        currentStatus: existing.status,
      }
    );
    return 'blocked';
  }
  return existing;
}

/**
 * Payment succeeded — mark escrow as held, update job payment status.
 *
 * If the PaymentIntent metadata marks this as a `job_tip`, we
 * short-circuit to the tip handler (tips don't have an escrow row).
 */
export async function handlePaymentIntentSucceeded(
  paymentIntent: Stripe.PaymentIntent,
  sendNotification: SendNotificationFn
): Promise<void> {
  logger.info('Payment succeeded webhook received', {
    service: 'stripe-webhook',
    paymentIntentId: paymentIntent.id,
  });

  // Tip-jar short-circuit — no escrow row to look up.
  if (paymentIntent.metadata?.type === 'job_tip') {
    await handleTipPaymentSucceeded(paymentIntent, sendNotification);
    return;
  }

  try {
    // Status guard: a late/duplicate/out-of-order payment_intent.succeeded
    // must NOT flip an escrow that has already progressed past 'held' back to
    // 'held' — that would re-open a released/completed escrow for a second
    // release. Look the row up first and bail on any post-held state.
    const { data: foundEscrow, error: lookupError } = await serverSupabase
      .from('escrow_transactions')
      .select('id, status, amount')
      .eq('payment_intent_id', paymentIntent.id)
      .maybeSingle();

    if (lookupError) {
      logger.error('Failed to look up escrow transaction', lookupError, {
        service: 'stripe-webhook',
        paymentIntentId: paymentIntent.id,
      });
      throw new Error('Failed to look up funded escrow transaction');
    }

    const existing =
      foundEscrow ||
      (paymentIntent.metadata?.fundingReservationId
        ? await reconcileReservedFundingIntent(paymentIntent)
        : null);

    if (!existing) {
      logger.warn('No escrow transaction found for payment intent', {
        service: 'stripe-webhook',
        paymentIntentId: paymentIntent.id,
      });
      return;
    }

    const TERMINAL_OR_RELEASING = [
      'pending_review',
      'awaiting_homeowner_approval',
      'release_pending',
      'released',
      'completed',
      'refunded',
      'disputed',
    ];
    if (TERMINAL_OR_RELEASING.includes(existing.status)) {
      logger.warn(
        'Ignoring payment_intent.succeeded for escrow already past held',
        {
          service: 'stripe-webhook',
          paymentIntentId: paymentIntent.id,
          escrowId: existing.id,
          currentStatus: existing.status,
        }
      );
      return;
    }

    const escrowAmountCents = await getEscrowCashRequirement(
      existing.id,
      Number(existing.amount),
      paymentIntent.id,
      paymentIntent.metadata
    );
    if (
      paymentIntent.currency.toLowerCase() !== 'gbp' ||
      !Number.isFinite(escrowAmountCents) ||
      paymentIntent.amount !== escrowAmountCents
    ) {
      logger.error('PaymentIntent does not match GBP escrow invariant', {
        service: 'stripe-webhook',
        paymentIntentId: paymentIntent.id,
        escrowId: existing.id,
        paymentCurrency: paymentIntent.currency,
        paymentAmountCents: paymentIntent.amount,
        escrowAmountCents,
      });
      return;
    }

    const escrowTransaction = await applyPaymentIntentState(
      paymentIntent.id,
      'succeeded',
      paymentIntent.amount,
      paymentIntent.currency
    );
    if (!escrowTransaction || escrowTransaction.status === 'pending_review')
      return;

    await reconcileInvoicePayment(paymentIntent);

    // Backfill payer/payee IDs if missing (with UUID validation)
    if (!escrowTransaction.payer_id || !escrowTransaction.payee_id) {
      // `payerId` is the actual funding account for delegated landlord /
      // manager jobs. Keep `homeownerId` as the legacy fallback for older
      // PaymentIntents that predate delegated-payer metadata.
      const payerId =
        paymentIntent.metadata?.payerId || paymentIntent.metadata?.homeownerId;
      const payerMetadataKey = paymentIntent.metadata?.payerId
        ? 'payerId'
        : 'homeownerId';
      const contractorId = paymentIntent.metadata?.contractorId;

      const validPayer = payerId && isValidUUID(payerId);
      const validContractor = contractorId && isValidUUID(contractorId);

      if (!validPayer && payerId) {
        logger.warn(`Invalid ${payerMetadataKey} UUID in payment metadata`, {
          service: 'stripe-webhook',
          paymentIntentId: paymentIntent.id,
          ...(payerMetadataKey === 'payerId'
            ? { payerId }
            : { homeownerId: payerId }),
        });
      }
      if (!validContractor && contractorId) {
        logger.warn('Invalid contractorId UUID in payment metadata', {
          service: 'stripe-webhook',
          paymentIntentId: paymentIntent.id,
          contractorId,
        });
      }

      if (validPayer && validContractor) {
        const { error: participantUpdateError } = await serverSupabase
          .from('escrow_transactions')
          .update({
            payer_id: payerId,
            payee_id: contractorId,
          })
          .eq('id', escrowTransaction.id);

        if (participantUpdateError) {
          logger.error(
            'Failed to backfill escrow participants from payment metadata',
            participantUpdateError,
            {
              service: 'stripe-webhook',
              paymentIntentId: paymentIntent.id,
              escrowId: escrowTransaction.id,
            }
          );
          throw new Error('Failed to persist escrow participants');
        }

        logger.info('Backfilled payer_id and payee_id for escrow transaction', {
          service: 'stripe-webhook',
          escrowId: escrowTransaction.id,
          payerId,
          contractorId,
        });
      }
    }

    logger.info('Escrow transaction updated to held', {
      service: 'stripe-webhook',
      escrowId: escrowTransaction.id,
    });

    // R6 #5 deferred: tell every stakeholder the job is funded. This is
    // where the 'payment_secured' canonical event fires — homeowner,
    // payer (landlord), contractor, and tenants (on rental properties)
    // all learn escrow is held; the contract still governs when work may start.
    try {
      const { notifyStakeholders } =
        await import('@/lib/services/notifications/JobStakeholderNotifier');
      const jobIdForFanout = escrowTransaction.job_id as string;
      await notifyStakeholders({
        jobId: jobIdForFanout,
        type: 'payment_secured',
        titleFor: (role) =>
          role === 'contractor'
            ? 'Payment secured — review start conditions'
            : role === 'tenant'
              ? 'Your repair is funded'
              : 'Payment secured in escrow',
        messageFor: (role) => {
          if (role === 'contractor')
            return 'The homeowner has funded this job. Check the signed agreement, cancellation period and job start conditions before beginning work. Payment remains held until the release conditions are met.';
          if (role === 'tenant')
            return 'The contractor can now schedule a visit. You’ll get another update when they start on site.';
          if (role === 'payer')
            return 'Your payment has been secured in escrow and will be released once the work is approved.';
          return 'Your payment has been secured in escrow and will be released after you approve the completed work.';
        },
        actionUrlFor: (role) =>
          role === 'contractor'
            ? contractorStartHref(jobIdForFanout)
            : `/jobs/${jobIdForFanout}`,
        emailTenants: true,
        tenantJobStatus: 'assigned',
      });
    } catch (fanoutErr) {
      logger.warn('Stakeholder fan-out on payment secured failed', {
        service: 'stripe-webhook',
        jobId: escrowTransaction.job_id,
        err: fanoutErr instanceof Error ? fanoutErr.message : String(fanoutErr),
      });
    }
  } catch (error) {
    logger.error('Error in handlePaymentIntentSucceeded', error, {
      service: 'stripe-webhook',
    });
    throw error;
  }
}

/**
 * Payment failed — mark escrow as failed, update job, notify homeowner.
 */
export async function handlePaymentIntentFailed(
  paymentIntent: Stripe.PaymentIntent,
  sendNotification: SendNotificationFn
): Promise<void> {
  logger.info('Payment failed webhook received', {
    service: 'stripe-webhook',
    paymentIntentId: paymentIntent.id,
  });

  try {
    const existing = await lookupEscrowForTerminalEvent(
      paymentIntent.id,
      'payment_intent.payment_failed'
    );
    if (existing === 'blocked') return;

    const escrowTransaction = await applyPaymentIntentState(
      paymentIntent.id,
      'failed'
    );
    if (!escrowTransaction) return;
    const jobId = escrowTransaction.job_id;
    if (jobId) {
      const homeownerId =
        escrowTransaction?.payer_id ||
        paymentIntent.metadata?.payerId ||
        paymentIntent.metadata?.homeownerId;
      if (homeownerId) {
        await sendNotification(
          homeownerId,
          'Payment Failed',
          'Your payment could not be processed. Please try again or use a different payment method.',
          'payment_failed',
          `/jobs/${jobId}`,
          {
            jobId,
            paymentIntentId: paymentIntent.id,
            paymentId: escrowTransaction.id,
          }
        );
      }
    }

    logger.info('Payment marked as failed', {
      service: 'stripe-webhook',
      paymentIntentId: paymentIntent.id,
      jobId,
    });
  } catch (error) {
    logger.error('Error in handlePaymentIntentFailed', error, {
      service: 'stripe-webhook',
    });
    throw error;
  }
}

/**
 * Payment cancelled — mark escrow as cancelled, update job.
 */
export async function handlePaymentIntentCanceled(
  paymentIntent: Stripe.PaymentIntent,
  _sendNotification: SendNotificationFn
): Promise<void> {
  logger.info('Payment canceled webhook received', {
    service: 'stripe-webhook',
    paymentIntentId: paymentIntent.id,
  });

  try {
    if (paymentIntent.metadata?.fundingReservationId) {
      await reconcileReservedFundingIntent(paymentIntent);
      return;
    }

    const existing = await lookupEscrowForTerminalEvent(
      paymentIntent.id,
      'payment_intent.canceled'
    );
    if (existing === 'blocked') return;

    await applyPaymentIntentState(paymentIntent.id, 'canceled');

    logger.info('Payment marked as canceled', {
      service: 'stripe-webhook',
      paymentIntentId: paymentIntent.id,
    });
  } catch (error) {
    logger.error('Error in handlePaymentIntentCanceled', error, {
      service: 'stripe-webhook',
    });
    throw error;
  }
}

/**
 * Payment requires 3D Secure or other action — notify homeowner to complete authentication.
 */
export async function handlePaymentIntentRequiresAction(
  paymentIntent: Stripe.PaymentIntent,
  sendNotification: SendNotificationFn
): Promise<void> {
  logger.info('Payment requires action webhook received', {
    service: 'stripe-webhook',
    paymentIntentId: paymentIntent.id,
  });

  try {
    const existing = await lookupEscrowForTerminalEvent(
      paymentIntent.id,
      'payment_intent.requires_action'
    );
    if (existing === 'blocked') return;
    const homeownerId =
      existing?.payer_id ||
      paymentIntent.metadata?.payerId ||
      paymentIntent.metadata?.homeownerId;
    const jobId = existing?.job_id || paymentIntent.metadata?.jobId;

    if (homeownerId) {
      await sendNotification(
        homeownerId,
        'Payment Requires Action',
        'Your payment requires additional verification (3D Secure). Please return to the payment page to complete authentication.',
        'payment_requires_action',
        jobId ? `/jobs/${jobId}` : '/payments',
        { jobId, paymentIntentId: paymentIntent.id, paymentId: existing?.id }
      );
    }

    logger.info('Payment requires_action notification sent', {
      service: 'stripe-webhook',
      paymentIntentId: paymentIntent.id,
      homeownerId,
      jobId,
    });
  } catch (error) {
    logger.error('Error in handlePaymentIntentRequiresAction', error, {
      service: 'stripe-webhook',
    });
    throw error;
  }
}
