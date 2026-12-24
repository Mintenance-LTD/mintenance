import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { z } from 'zod';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { getAppUrl } from '@/lib/env';
import { stripe } from '@/lib/stripe';
import {
  FeeCalculationService,
  type PaymentType,
} from '@/lib/services/payment/FeeCalculationService';
import { validateRequest } from '@/lib/validation/validator';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { MAX_JOB_PAYMENT_GBP } from '@mintenance/api-contracts';
import { fundingAgreement } from '@/lib/services/payment/agreement-funding';
import {
  checkIdempotency,
  getDeterministicIdempotencyKeyFromRequest,
  releaseIdempotencyClaim,
  releaseOnError,
  storeIdempotencyResult,
} from '@/lib/idempotency';

const bodySchema = z.object({
  priceId: z.string().min(1, 'Price ID is required'),
  jobId: z.string().uuid().optional(),
  bidId: z.string().uuid().optional(),
  contractorId: z.string().uuid().optional(),
  quantity: z.number().int().positive().optional().default(1),
  paymentType: z
    .enum(['deposit', 'final', 'milestone'])
    .optional()
    .default('final'),
});

/**
 * POST /api/payments/embedded-checkout
 * Create an embedded Stripe Checkout Session
 */
export const POST = withApiHandler(
  { rateLimit: { maxRequests: 20, criticality: 'payment' } },
  async (request, { user }) => {
    // Validate and sanitize input using Zod schema
    const validation = await validateRequest(request, bodySchema);
    if ('headers' in validation) {
      return validation;
    }

    const { priceId, jobId, bidId, contractorId, quantity, paymentType } =
      validation.data;

    // Get price details to calculate amount
    let paymentAmount: number | null = null;
    let currency = 'gbp';

    try {
      const price = await stripe.prices.retrieve(priceId);
      paymentAmount = (price.unit_amount || 0) / 100;
      currency = price.currency;
    } catch (error) {
      logger.error('Failed to retrieve price', error, {
        service: 'payments',
        priceId,
      });
      return NextResponse.json({ error: 'Invalid price ID' }, { status: 400 });
    }

    // If jobId is provided, validate job ownership and set up marketplace payment
    let contractorStripeAccountId: string | null = null;
    let applicationFeeAmount: number | null = null;
    let jobHomeownerId: string | null = null;
    let jobContractorId: string | null = null;
    // Server-authoritative amount for the marketplace path (audit C2). Stays
    // null for non-marketplace checkout. When set, it — NOT the client priceId
    // — is what gets charged and recorded in escrow.
    let authoritativeAmount: number | null = null;
    let acceptedBidId: string | null = null;
    let acceptedVersion: number | null = null;
    let acceptedContractId: string | null = null;

    if (jobId) {
      // Marketplace bid amounts and escrow records are denominated in GBP.
      // The client still supplies a priceId for compatibility, but its
      // currency must not control the authoritative marketplace charge.
      if (currency.toLowerCase() !== 'gbp') {
        logger.warn('Marketplace checkout rejected non-GBP price', {
          service: 'payments',
          userId: user.id,
          jobId,
          priceId,
          currency,
        });
        return NextResponse.json(
          { error: 'Marketplace payments must use a GBP price.' },
          { status: 400 }
        );
      }

      const { data: jobData, error: jobError } = await serverSupabase
        .from('jobs')
        .select('id, title, homeowner_id, payer_user_id, contractor_id, budget')
        .eq('id', jobId)
        .single();

      if (
        jobError ||
        !jobData ||
        (jobData.payer_user_id ?? jobData.homeowner_id) !== user.id
      ) {
        logger.warn('Job access denied or not found', {
          service: 'payments',
          jobId,
          userId: user.id,
          error: jobError?.message,
        });
        return NextResponse.json(
          { error: 'Job not found or access denied' },
          { status: 404 }
        );
      }

      jobHomeownerId = jobData.homeowner_id;

      // Validate contractor matches if provided
      jobContractorId = jobData.contractor_id;
      if (contractorId && jobData.contractor_id !== contractorId) {
        return NextResponse.json(
          { error: 'Contractor does not match job assignment' },
          { status: 400 }
        );
      }

      if (!jobData.contractor_id) {
        return NextResponse.json(
          { error: 'Job has no assigned contractor' },
          { status: 400 }
        );
      }

      const { data: contract, error: contractError } = await serverSupabase
        .from('contracts')
        .select(
          'id, status, amount, contract_version, cancellation_requested_at, terms'
        )
        .eq('job_id', jobId)
        .eq('contractor_id', jobData.contractor_id)
        .eq('status', 'accepted')
        .single();

      if (contractError || !contract) {
        return NextResponse.json(
          {
            error:
              'Contract must be signed by both parties before payment can be created',
          },
          { status: 400 }
        );
      }

      const { data: acceptedBid } = await serverSupabase
        .from('bids')
        .select('id, amount, status')
        .eq('job_id', jobId)
        .eq('contractor_id', jobData.contractor_id)
        .eq('status', 'accepted')
        .single();

      // PostgREST may preserve PostgreSQL NUMERIC values as strings. Normalize
      // at this trust boundary so the embedded-checkout path accepts the same
      // valid bids as the canonical create-intent route.
      const acceptedBidAmount = Number(acceptedBid?.amount);
      if (
        !acceptedBid ||
        !Number.isFinite(acceptedBidAmount) ||
        acceptedBidAmount <= 0
      ) {
        return NextResponse.json(
          {
            error:
              'Cannot create payment: no valid accepted bid exists for this job and contractor.',
          },
          { status: 400 }
        );
      }

      const ABSOLUTE_MAX_PAYMENT = MAX_JOB_PAYMENT_GBP;
      if (acceptedBidAmount > ABSOLUTE_MAX_PAYMENT) {
        return NextResponse.json(
          { error: 'Bid amount exceeds platform maximum.' },
          { status: 400 }
        );
      }

      // Block a second funding attempt when a non-terminal escrow already
      // exists for the job (pending/held/release_pending/completed).
      const BLOCKING_ESCROW_STATUSES = [
        'pending',
        'held',
        'awaiting_homeowner_approval',
        'pending_review',
        'disputed',
        'released',
        'release_pending',
        'completed',
      ];
      const { data: blockingEscrowRows, error: blockingEscrowErr } =
        await serverSupabase
          .from('escrow_transactions')
          .select('id, status')
          .eq('job_id', jobId)
          .in('status', BLOCKING_ESCROW_STATUSES);

      if (blockingEscrowErr) {
        logger.error(
          'Failed to check existing escrow before embedded checkout',
          blockingEscrowErr,
          { service: 'payments', userId: user.id, jobId }
        );
        return NextResponse.json(
          { error: 'Could not verify escrow state. Please try again.' },
          { status: 400 }
        );
      }
      if (blockingEscrowRows && blockingEscrowRows.length > 0) {
        return NextResponse.json(
          {
            error: 'A payment is already in progress or received for this job.',
          },
          { status: 400 }
        );
      }

      const agreement = fundingAgreement(contract, acceptedBid);
      acceptedVersion = agreement.contractVersion;
      authoritativeAmount = agreement.grossMinor / 100;
      acceptedBidId = acceptedBid.id;
      acceptedContractId = contract.id;
      if (
        paymentAmount !== null &&
        Math.round(paymentAmount * (quantity ?? 1) * 100) !==
          Math.round(authoritativeAmount * 100)
      ) {
        logger.warn(
          'Client priceId diverged from accepted bid in embedded-checkout; using server amount',
          {
            service: 'payments',
            jobId,
            userId: user.id,
            clientAmount: paymentAmount * (quantity ?? 1),
            bidAmount: authoritativeAmount,
          }
        );
      }

      // Get contractor's Stripe Connect account for marketplace payment
      if (jobData.contractor_id) {
        const { data: contractor, error: contractorError } =
          await serverSupabase
            .from('profiles')
            .select('stripe_connect_account_id')
            .eq('id', jobData.contractor_id)
            .single();

        if (contractorError || !contractor?.stripe_connect_account_id) {
          logger.warn('Contractor missing Stripe Connect account', {
            service: 'payments',
            contractorId: jobData.contractor_id,
            jobId,
          });
          return NextResponse.json(
            { error: 'Contractor has not set up payment account' },
            { status: 400 }
          );
        }

        contractorStripeAccountId = contractor.stripe_connect_account_id;

        // Calculate platform fee for marketplace payment. 2026-05-22 Sprint 2:
        // fee is now tier-aware — Basic 12%, Pro 8%, Business 5%. Early-access
        // contractors are mapped to Business via resolveContractorTier().
        const contractorTier =
          await FeeCalculationService.resolveContractorTier(
            jobData.contractor_id
          );
        const totalAmount = authoritativeAmount ?? 0;
        const feeBreakdown = FeeCalculationService.calculateFees(totalAmount, {
          paymentType: paymentType as PaymentType,
          contractorTier,
        });

        // Application fee amount in cents (platform fee)
        applicationFeeAmount = Math.round(feeBreakdown.platformFee * 100);
      }
    }

    // Claim before creating the Stripe session. The earlier validation is
    // intentionally outside the claim; it has no side effects. From this
    // point onward, the claim covers both Stripe session creation and the
    // marketplace escrow insert so concurrent double-clicks cannot create
    // two checkout sessions or two escrow rows.
    const checkoutOperation = 'create_embedded_checkout';
    const checkoutResource = [
      jobId || 'non-marketplace',
      acceptedBidId || priceId,
      acceptedContractId || '',
      String(acceptedVersion ?? ''),
      String(authoritativeAmount ?? ''),
      contractorId || '',
      paymentType || 'final',
      String(quantity ?? 1),
    ].join(':');
    const idempotencyKey = getDeterministicIdempotencyKeyFromRequest(
      request,
      checkoutOperation,
      user.id,
      checkoutResource
    );
    const idempotencyCheck = await checkIdempotency(
      idempotencyKey,
      checkoutOperation,
      true,
      { userId: user.id, request: validation.data }
    );
    if (idempotencyCheck?.isDuplicate && idempotencyCheck.cachedResult) {
      logger.info('Duplicate embedded checkout detected', {
        service: 'payments',
        idempotencyKey,
        userId: user.id,
        jobId,
      });
      return NextResponse.json(idempotencyCheck.cachedResult);
    }

    return releaseOnError(
      idempotencyKey,
      checkoutOperation,
      async () => {
        // Get the base URL for return URL
        const baseUrl = getAppUrl();
        const returnUrl = `${baseUrl}/checkout/return?session_id={CHECKOUT_SESSION_ID}`;

        // Create metadata for tracking
        const metadata: Record<string, string> = {
          userId: user.id,
          userEmail: user.email || '',
          payerId: user.id,
          paymentType: paymentType ?? 'final',
        };

        if (jobId) {
          metadata.jobId = jobId;
          if (jobHomeownerId) {
            metadata.homeownerId = jobHomeownerId;
          }
        }

        if (bidId) {
          metadata.bidId = bidId;
        }

        if (jobContractorId) {
          metadata.contractorId = jobContractorId;
        }

        // Mirror trusted identity onto the PaymentIntent as well as Checkout.
        // Build payment intent data for marketplace payments
        const paymentIntentData: Stripe.Checkout.SessionCreateParams.PaymentIntentData =
          { metadata };

        // Store contractor account ID in metadata for later escrow release
        if (contractorStripeAccountId) {
          metadata.isMarketplacePayment = 'true';
          metadata.contractorStripeAccountId = contractorStripeAccountId;
          metadata.platformFeeAmount = applicationFeeAmount
            ? (applicationFeeAmount / 100).toString()
            : '0';

          const totalAmount = authoritativeAmount ?? 0;
          metadata.totalAmount = totalAmount.toString();
          if (acceptedBidId) metadata.bidId = acceptedBidId;
          if (acceptedContractId) metadata.contractId = acceptedContractId;
          if (acceptedVersion)
            metadata.contractVersion = String(acceptedVersion);
        }

        const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] =
          authoritativeAmount !== null
            ? [
                {
                  price_data: {
                    currency: currency.toLowerCase(),
                    unit_amount: Math.round(authoritativeAmount * 100),
                    product_data: {
                      name: `Escrow payment${jobId ? ` for job ${jobId}` : ''}`,
                    },
                  },
                  quantity: 1,
                },
              ]
            : [
                {
                  price: priceId,
                  quantity,
                },
              ];

        // Create Checkout Session with embedded mode ('embedded' was renamed
        // to 'embedded_page' in the 2025-09-30.clover API; same behaviour, and
        // session.client_secret is still returned for Stripe.js initEmbeddedCheckout)
        const session = await stripe.checkout.sessions.create(
          {
            ui_mode: 'embedded_page',
            line_items: lineItems,
            mode: 'payment',
            return_url: returnUrl,
            metadata,
            customer_email: user.email || undefined,
            ...(Object.keys(paymentIntentData).length > 0 && {
              payment_intent_data: paymentIntentData,
            }),
          },
          {
            idempotencyKey: `checkout_session_${idempotencyKey}`.substring(
              0,
              255
            ),
          }
        );

        // If this is a marketplace payment, create escrow transaction record.
        // amount is the server-authoritative accepted-bid amount (audit C2) —
        // identical to what the Checkout Session charges via price_data above.
        if (jobId && contractorStripeAccountId) {
          const { data: job, error: jobError } = await serverSupabase
            .from('jobs')
            .select('homeowner_id, payer_user_id, contractor_id')
            .eq('id', jobId)
            .single();

          if (jobError || !job?.contractor_id) {
            logger.error(
              'Failed to load job before escrow creation',
              jobError,
              {
                service: 'payments',
                sessionId: session.id,
                jobId,
              }
            );
            try {
              await stripe.checkout.sessions.expire(session.id);
            } catch (expireError) {
              logger.error(
                'Failed to expire checkout session after job lookup failure',
                expireError,
                {
                  service: 'payments',
                  sessionId: session.id,
                  jobId,
                }
              );
            }
            await releaseIdempotencyClaim(
              idempotencyKey,
              checkoutOperation,
              idempotencyCheck?.ownership
            );
            return NextResponse.json(
              { error: 'Payment setup failed. Please try again.' },
              { status: 500 }
            );
          }

          const { error: escrowError } = await serverSupabase
            .from('escrow_transactions')
            .insert({
              job_id: jobId,
              payer_id: job?.payer_user_id || job?.homeowner_id || user.id,
              payee_id: job?.contractor_id,
              amount: authoritativeAmount ?? 0,
              status: 'pending',
              payment_type: paymentType,
              stripe_checkout_session_id: session.id,
              metadata: {
                bid_id: acceptedBidId,
                contract_id: acceptedContractId,
                contract_version: acceptedVersion,
                source: 'embedded-checkout',
              },
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });

          if (escrowError) {
            logger.error(
              'Failed to create escrow transaction for checkout session — aborting checkout',
              escrowError,
              {
                service: 'payments',
                sessionId: session.id,
                jobId,
              }
            );
            // SECURITY: Fail loudly — a checkout without an escrow record creates an unrecoverable
            // inconsistency where payment is charged but no escrow exists.
            try {
              await stripe.checkout.sessions.expire(session.id);
            } catch (expireError) {
              logger.error(
                'Failed to expire checkout session after escrow failure',
                expireError,
                {
                  service: 'payments',
                  sessionId: session.id,
                }
              );
            }
            await releaseIdempotencyClaim(
              idempotencyKey,
              checkoutOperation,
              idempotencyCheck?.ownership
            );
            return NextResponse.json(
              { error: 'Payment setup failed. Please try again.' },
              { status: 500 }
            );
          }
        }

        logger.info('Embedded checkout session created', {
          service: 'payments',
          sessionId: session.id,
          userId: user.id,
          jobId: jobId || undefined,
          isMarketplacePayment: !!contractorStripeAccountId,
          platformFeeAmount: applicationFeeAmount
            ? applicationFeeAmount / 100
            : undefined,
        });

        const responseData = {
          clientSecret: session.client_secret,
          sessionId: session.id,
          isMarketplacePayment: !!contractorStripeAccountId,
        };
        await storeIdempotencyResult(
          idempotencyKey,
          checkoutOperation,
          responseData,
          user.id,
          {
            jobId: jobId || null,
            sessionId: session.id,
            isMarketplacePayment: !!contractorStripeAccountId,
          },
          idempotencyCheck?.ownership
        );

        return NextResponse.json(responseData);
      },
      idempotencyCheck?.ownership
    );
  }
);
