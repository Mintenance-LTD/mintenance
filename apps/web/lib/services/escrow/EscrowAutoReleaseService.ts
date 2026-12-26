import { settleFeeOnlyEscrow } from '@/lib/services/payment/FeeOnlySettlementService';
import { verifyEscrowFunding } from '@/lib/services/payment/EscrowFundingService';
import { createEscrowTransfer } from '@/lib/services/payment/EscrowTransferService';
/**
 * Escrow Auto-Release Service
 *
 * Extracted from cron/escrow-auto-release route handler.
 * Processes eligible escrows for automatic release: evaluates conditions,
 * calculates fees, transfers to contractor via Stripe, and updates records.
 */

import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { EscrowReleaseAgent } from '@/lib/services/agents/EscrowReleaseAgent';
import { notifyAutoRelease } from './escrow-release-notifications';
import { releaseBasis, type ApprovalEvidence } from './approval-evidence';
import {
  EXCLUDE_CONFIRMED_OWNER_TESTS,
  isConfirmedOwnerTest,
} from './owner-test-exclusion';
import {
  getChargeId,
  notifyMissingStripeAccount,
  blockEscrow,
  fetchContractorStripeAccounts,
} from './escrow-release-helpers';
import {
  FeeCalculationService,
  type PaymentType,
} from '@/lib/services/payment/FeeCalculationService';
import { FeeTransferService } from '@/lib/services/payment/FeeTransferService';
// Audit P2 (2026-05-10): use the centralised `stripe` proxy from
// `lib/stripe.ts` so this service inherits the canonical API version
// (currently '2025-01-27.acacia'). The previous local construction
// pinned '2024-04-10' and was ~9 months behind the rest of the
// platform — risk of subtle behavioural drift on transfers.create /
// paymentIntents.capture / accounts.retrieve responses.

const ESCROW_BATCH_LIMIT = 50;

interface AutoReleaseResults {
  evaluated: number;
  released: number;
  errors: number;
  delayed: number;
}

interface EligibleEscrow extends ApprovalEvidence {
  id: string;
  job_id: string;
  payer_id: string;
  payee_id: string;
  amount: number | null;
  status: string;
  payment_type: string | null;
  payment_intent_id: string | null;
  metadata: Record<string, unknown> | null;
  auto_release_enabled: boolean;
  auto_release_date: string | null;
  admin_hold_status: string;
  homeowner_approval: boolean;
  cooling_off_ends_at: string | null;
  jobs: {
    id: string;
    status: string;
    contractor_id: string;
    homeowner_id: string;
    title: string;
  } | null;
}

export class EscrowAutoReleaseService {
  /**
   * Process all eligible escrows for auto-release.
   */
  static async processAutoReleases(): Promise<AutoReleaseResults> {
    const results: AutoReleaseResults = {
      evaluated: 0,
      released: 0,
      errors: 0,
      delayed: 0,
    };

    const now = new Date();

    // Fetch eligible escrows
    const { data: rows, error: fetchError } = await serverSupabase
      .from('escrow_transactions')
      .select(
        `
        id, job_id, payer_id, payee_id, amount, status,
        payment_type, payment_intent_id, metadata,
        auto_release_enabled, auto_release_date,
        admin_hold_status, homeowner_approval, cooling_off_ends_at,
        approval_source, approval_actor_id, homeowner_approval_at,
        homeowner_inspection_completed, release_reason,
        jobs (id, status, contractor_id, homeowner_id, title)
      `
      )
      .eq('status', 'held')
      .eq('auto_release_enabled', true)
      .or(EXCLUDE_CONFIRMED_OWNER_TESTS)
      // Must include NULL: admin_hold_status has no DEFAULT / is unset at escrow
      // creation, so a positive `.in([...])` dropped every normal escrow (IN
      // excludes NULL). The in-loop admin_hold/pending_review skip is the guard.
      .or(
        'admin_hold_status.is.null,admin_hold_status.in.(none,admin_approved)'
      )
      .lte('auto_release_date', now.toISOString())
      .limit(ESCROW_BATCH_LIMIT);

    if (fetchError) {
      logger.error('Error fetching eligible escrows', {
        service: 'EscrowAutoReleaseService',
        error: fetchError.message,
      });
      throw new Error('Failed to fetch eligible escrows');
    }

    const eligibleEscrows = (
      rows as unknown as EligibleEscrow[] | null
    )?.filter((row) => !isConfirmedOwnerTest(row.metadata));
    if (!eligibleEscrows?.length) {
      return results;
    }

    // Pre-fetch contractor Stripe accounts to avoid N+1 queries
    const contractorStripeMap = await fetchContractorStripeAccounts(
      eligibleEscrows
        .map((e) => e.payee_id)
        .filter((id): id is string => Boolean(id))
    );

    // Process each escrow
    for (const escrow of eligibleEscrows) {
      try {
        results.evaluated++;

        const job = escrow.jobs;
        if (!job || job.status !== 'completed') continue;

        // Skip admin-held escrows
        if (
          escrow.admin_hold_status === 'admin_hold' ||
          escrow.admin_hold_status === 'pending_review'
        ) {
          continue;
        }

        // Skip if cooling-off period not passed
        if (
          escrow.cooling_off_ends_at &&
          new Date(escrow.cooling_off_ends_at) > now
        ) {
          continue;
        }

        // Evaluate auto-release conditions
        const evaluation = await EscrowReleaseAgent.evaluateAutoRelease(
          escrow.id
        );
        if (!evaluation || !evaluation.success) {
          if (evaluation?.message?.includes('delayed')) {
            results.delayed++;
          }
          continue;
        }

        // Process the release
        const released = await this.releaseEscrow(
          escrow,
          job,
          contractorStripeMap
        );
        if (released) {
          results.released++;
        } else {
          results.errors++;
        }
      } catch (error) {
        logger.error('Error processing escrow auto-release', error, {
          service: 'EscrowAutoReleaseService',
          escrowId: escrow.id,
        });
        results.errors++;
      }
    }

    return results;
  }

  /**
   * Execute the Stripe transfer and update escrow records.
   */
  private static async releaseEscrow(
    escrow: EligibleEscrow,
    job: NonNullable<EligibleEscrow['jobs']>,
    contractorStripeMap: Map<string, string>
  ): Promise<boolean> {
    // LFC-P1-1: the payee is locked at escrow creation in payee_id.
    // If the job's contractor has been reassigned since, funds must NOT
    // follow the new contractor — they must go to the original payee (or
    // be blocked and reviewed). Reject the release if they diverged.
    if (!escrow.payee_id) {
      await blockEscrow(escrow.id, 'missing_payee_id');
      return false;
    }
    if (escrow.payee_id !== job.contractor_id) {
      logger.error(
        'Escrow payee_id does not match current job.contractor_id — blocking release',
        {
          service: 'EscrowAutoReleaseService',
          escrowId: escrow.id,
          jobId: job.id,
          escrowPayeeId: escrow.payee_id,
          jobContractorId: job.contractor_id,
        }
      );
      await blockEscrow(escrow.id, 'payee_contractor_mismatch');
      return false;
    }

    const contractorStripeAccountId = contractorStripeMap.get(escrow.payee_id);

    if (!contractorStripeAccountId) {
      await notifyMissingStripeAccount(escrow, job);
      return false;
    }

    // Calculate fees.
    //
    // 2026-05-27 whole-app review Critical #1: resolve the contractor's
    // tier ONCE at the top of the release flow and thread it through
    // every fee-affecting call (calculateFees here + both
    // transferPlatformFee calls below). Previously this site computed
    // the breakdown with the default 12% rate, then updated
    // escrow_transactions.platform_fee + contractor_payout from THAT
    // breakdown — so Pro / Business contractors were over-charged on
    // both the escrow row AND the platform_fee_transfers row. Manual
    // release-escrow already does this; the cron path didn't.
    const paymentType = (escrow.payment_type as PaymentType) || 'final';
    const contractorTier = await FeeCalculationService.resolveContractorTier(
      escrow.payee_id
    );
    // Share the atomic remaining-principal claim with manual release.
    // The database serializes this against refunds and competing releases.
    const { data: claimed, error: claimError } = await serverSupabase.rpc(
      'claim_escrow_release',
      {
        p_escrow_id: escrow.id,
        p_release_reason: 'auto_release',
        p_reconciliation_id: crypto.randomUUID(),
      }
    );

    if (claimError) {
      logger.error('Failed to claim escrow for auto-release', {
        service: 'EscrowAutoReleaseService',
        escrowId: escrow.id,
        error: claimError.message,
      });
      return false;
    }
    if (!claimed || claimed.length === 0) {
      // Another release path (manual route or a concurrent cron run) already
      // claimed this escrow. Not an error — just skip it this pass.
      logger.info('Escrow already claimed by another release path — skipping', {
        service: 'EscrowAutoReleaseService',
        escrowId: escrow.id,
      });
      return false;
    }

    const remainingMinor = claimed[0].remaining_minor;
    if (!Number.isSafeInteger(remainingMinor) || remainingMinor <= 0) {
      throw new Error('Remaining escrow principal could not be verified');
    }
    const releaseAmount = remainingMinor / 100;
    const feeBreakdown = FeeCalculationService.calculateFees(releaseAmount, {
      paymentType,
      contractorTier,
    });
    const contractorAmountCents = Math.round(
      feeBreakdown.contractorAmount * 100
    );

    if (contractorAmountCents === 0) {
      await settleFeeOnlyEscrow(escrow.id, remainingMinor, null);
      return true;
    }

    // Accumulation mode: skip direct transfer, credit the payout balance.
    // The weekly cron (/api/cron/contractor-payouts) will issue the Stripe
    // transfer once the contractor's pending balance crosses the threshold.
    // See docs/STRIPE_CONNECT_INTEGRATION.md for the weekly payout model.
    if (process.env.ESCROW_USE_PAYOUT_ACCUMULATION === 'true') {
      const { accumulateEarnings } =
        await import('@/lib/stripe/connect/payouts');
      try {
        await verifyEscrowFunding(escrow.id);
        await accumulateEarnings({
          contractorId: escrow.payee_id,
          amountMinor: contractorAmountCents,
          currency: 'GBP',
          jobId: job.id,
        });
      } catch (error) {
        logger.error(
          'Failed to accumulate escrow earnings; releasing claim for retry',
          error,
          {
            service: 'EscrowAutoReleaseService',
            escrowId: escrow.id,
            jobId: job.id,
          }
        );
        await serverSupabase
          .from('escrow_transactions')
          .update({
            status: 'held',
            release_blocked_reason:
              'Payment verification or earnings credit failed. Support reconciliation is required before payout.',
            updated_at: new Date().toISOString(),
          })
          .eq('id', escrow.id)
          .eq('status', 'release_pending');
        return false;
      }

      // Still need to track platform fee + update escrow even though we
      // didn't transfer now. The fee-transfer is handled on actual payout.
      const chargeIdAcc = await getChargeId(escrow.payment_intent_id);
      let feeTransferResultAcc;
      try {
        feeTransferResultAcc = await FeeTransferService.transferPlatformFee({
          escrowTransactionId: escrow.id,
          jobId: job.id,
          contractorId: escrow.payee_id,
          amount: releaseAmount,
          paymentIntentId: escrow.payment_intent_id || '',
          chargeId: chargeIdAcc,
          paymentType,
          contractorTier, // audit: thread tier through to fee-transfer record
        });
      } catch (error) {
        logger.error(
          'Failed to create fee transfer record (accumulation mode)',
          error,
          {
            service: 'EscrowAutoReleaseService',
            escrowId: escrow.id,
          }
        );
      }

      const { data: accumulatedRows, error: accUpdateErr } =
        await serverSupabase
          .from('escrow_transactions')
          .update({
            status: 'completed',
            released_at: new Date().toISOString(),
            release_reason: 'auto_release_accumulated',
            release_blocked_reason: null,
            updated_at: new Date().toISOString(),
            // transfer_id intentionally null — will be set by weekly payout
            platform_fee: feeBreakdown.platformFee,
            contractor_payout: feeBreakdown.contractorAmount,
            stripe_processing_fee: feeBreakdown.stripeFee,
            fee_transfer_status: feeTransferResultAcc?.status || 'pending',
            fee_transfer_id: feeTransferResultAcc?.feeTransferId || null,
            metadata: {
              ...(typeof escrow.metadata === 'object' && escrow.metadata
                ? escrow.metadata
                : {}),
              auto_released: true,
              auto_released_at: new Date().toISOString(),
              payout_mode: 'accumulated',
            },
          })
          .eq('id', escrow.id)
          .eq('status', 'release_pending')
          .select('id');

      if (accUpdateErr || !accumulatedRows || accumulatedRows.length === 0) {
        logger.error('Failed to update escrow after accumulated release', {
          service: 'EscrowAutoReleaseService',
          escrowId: escrow.id,
          error:
            accUpdateErr ??
            new Error(
              'Accumulated release updated no escrow rows; manual reconciliation required'
            ),
        });
        return false;
      }

      logger.info('Escrow auto-released via accumulation mode', {
        service: 'EscrowAutoReleaseService',
        escrowId: escrow.id,
        contractorId: job.contractor_id,
        amountMinor: contractorAmountCents,
      });
      await notifyAutoRelease({
        escrowId: escrow.id,
        jobId: job.id,
        jobTitle: job.title,
        contractorId: escrow.payee_id,
        homeownerId: escrow.payer_id,
        basis: releaseBasis(escrow),
        contractorAmount: feeBreakdown.contractorAmount,
        mode: 'accumulated',
      });
      return true;
    }

    // Direct-transfer mode (default): create Stripe transfer immediately.
    // The escrow id is used as the Stripe idempotency key so that even if this
    // code path is somehow entered twice for the same escrow, Stripe returns
    // the original transfer instead of creating a second one (defence in depth
    // on top of the DB claim above).
    let transfer: { id: string };
    try {
      transfer = await createEscrowTransfer(
        escrow.id,
        contractorAmountCents,
        contractorStripeAccountId
      );
    } catch (error) {
      // The attempt survives uncertain provider outcomes. Retrying this escrow
      // uses the same provider operation, including across manual/cron paths.
      await serverSupabase
        .from('escrow_transactions')
        .update({ status: 'held', updated_at: new Date().toISOString() })
        .eq('id', escrow.id)
        .eq('status', 'release_pending');
      throw error;
    }

    // Track platform fee
    const chargeId = await getChargeId(escrow.payment_intent_id);
    let feeTransferResult;
    try {
      feeTransferResult = await FeeTransferService.transferPlatformFee({
        escrowTransactionId: escrow.id,
        jobId: job.id,
        contractorId: escrow.payee_id,
        amount: releaseAmount,
        paymentIntentId: escrow.payment_intent_id || '',
        chargeId,
        paymentType,
        contractorTier, // audit: thread tier through to fee-transfer record
      });
    } catch (error) {
      logger.error(
        'Failed to create fee transfer record in auto-release',
        error,
        {
          service: 'EscrowAutoReleaseService',
          escrowId: escrow.id,
        }
      );
    }

    // Update escrow record
    const updateData: Record<string, unknown> = {
      status: 'completed',
      released_at: new Date().toISOString(),
      release_reason: 'auto_release',
      updated_at: new Date().toISOString(),
      transfer_id: transfer.id,
      platform_fee: feeBreakdown.platformFee,
      contractor_payout: feeBreakdown.contractorAmount,
      stripe_processing_fee: feeBreakdown.stripeFee,
      fee_transfer_status: feeTransferResult?.status || 'pending',
      fee_transfer_id: feeTransferResult?.feeTransferId || null,
      metadata: {
        ...(typeof escrow.metadata === 'object' && escrow.metadata
          ? escrow.metadata
          : {}),
        auto_released: true,
        auto_released_at: new Date().toISOString(),
      },
    };

    const { data: updatedRows, error: updateError } = await serverSupabase
      .from('escrow_transactions')
      .update(updateData)
      .eq('id', escrow.id)
      .eq('status', 'release_pending')
      .select('id');

    if (updateError || !updatedRows || updatedRows.length === 0) {
      const finalizationError =
        updateError ??
        new Error(
          'Auto-release finalization updated no escrow rows; status may still be release_pending'
        );
      logger.error('Failed to update escrow after auto-release', {
        service: 'EscrowAutoReleaseService',
        escrowId: escrow.id,
        error: finalizationError.message,
      });

      // Preserve the successful transfer. A later retry reads its durable
      // transfer ID and finalizes this escrow without paying or reversing again.
      const { error: revertError } = await serverSupabase
        .from('escrow_transactions')
        .update({ status: 'held', updated_at: new Date().toISOString() })
        .eq('id', escrow.id)
        .eq('status', 'release_pending');
      if (revertError) {
        logger.error(
          'Failed to revert escrow claim after transfer finalization failure',
          {
            service: 'EscrowAutoReleaseService',
            escrowId: escrow.id,
            error: revertError.message,
          }
        );
      }

      return false;
    }

    logger.info('Escrow auto-released successfully', {
      service: 'EscrowAutoReleaseService',
      escrowId: escrow.id,
      transferId: transfer.id,
      originalAmount: escrow.amount,
      platformFee: feeBreakdown.platformFee,
      contractorAmount: feeBreakdown.contractorAmount,
      feeTransferId: feeTransferResult?.feeTransferId,
    });

    await notifyAutoRelease({
      escrowId: escrow.id,
      jobId: job.id,
      jobTitle: job.title,
      contractorId: escrow.payee_id,
      homeownerId: escrow.payer_id,
      basis: releaseBasis(escrow),
      contractorAmount: feeBreakdown.contractorAmount,
      mode: 'direct',
    });
    return true;
  }
}
