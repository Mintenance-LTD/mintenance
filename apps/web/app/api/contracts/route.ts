import { prepareExplicitObligations } from '@/lib/services/contracts/explicit-obligations';
import { gbpMinor } from '@/lib/services/payment/agreement-funding';
import { NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger, JOB_STATUS, CONTRACT_STATUS } from '@mintenance/shared';
import {
  ForbiddenError,
  NotFoundError,
  BadRequestError,
  InternalServerError,
} from '@/lib/errors/api-error';
import { validateRequest } from '@/lib/validation/validator';
import {
  createContractSchema,
  updateContractSchema,
} from '@/lib/validation/schemas';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { EmailService } from '@/lib/email-service';
import { isValidUUID } from '@/lib/validation/uuid';
import { NotificationService } from '@/lib/services/notifications/NotificationService';

// Type definitions for contracts
interface ContractTerms {
  [key: string]: string | number | boolean | null;
}

interface ContractUpdateData {
  title?: string;
  description?: string;
  amount?: number;
  start_date?: string | null;
  end_date?: string | null;
  terms?: ContractTerms;
  status?: string;
  updated_at: string;
}

export const GET = withApiHandler(
  { csrf: false },
  async (request, { user }) => {
    const searchParams = request.nextUrl.searchParams;
    const jobId = searchParams.get('job_id');
    const contractId = searchParams.get('contract_id');
    const status = searchParams.get('status');
    if (contractId !== null && !isValidUUID(contractId)) {
      throw new BadRequestError('Invalid contract ID format');
    }

    // 2026-05-13 bid → contract pipeline audit: pull the linked
    // contractor_quotes row inline so the UI can render the actual
    // quote breakdown (line items, tax, terms) that the contractor
    // submitted alongside their bid. Previously the contract page only
    // had `amount` to render, even though `contracts.quote_id` already
    // existed in the schema — the auto-create flow now populates it,
    // and the contractor "Edit Contract" dialog has been populating
    // it for months. This embed activates that data.
    // scoping-check: ok — before awaiting, the role branch below restricts this
    // query to this contractor, homeowner, or server-assigned payer's jobs;
    // all other roles throw. The query builder is not executed before then.
    let query = serverSupabase.from('contracts').select(`
      id, job_id, contractor_id, homeowner_id, status, title, description, amount,
      start_date, end_date, terms, contractor_signed_at, homeowner_signed_at,
      sent_at, contractor_company_name, contractor_license_registration, contractor_license_type,
      quote_id, created_at, updated_at, agreement_formed_at, cancellation_deadline, cancellation_requested_at,
      contractor:profiles!contractor_id(first_name, last_name, company_name, profile_image_url, insurance_expiry_date),
      homeowner:profiles!homeowner_id(first_name, last_name),
      quote:contractor_quotes!quote_id(id, subtotal, tax_rate, tax_amount, total_amount, line_items, terms, quote_number, valid_until)
    `);

    // Apply filters to the contracts query before the homeowner payer lookup
    // below. Besides keeping the query construction easy to follow, this
    // prevents static schema validation from attributing these contract
    // filters to the nested jobs lookup.
    if (jobId) {
      query = query.eq('job_id', jobId);
      // Job actions operate on the current agreement; explicit status filters
      // and the unfiltered document list can still retrieve cancelled history.
      if (!status && !contractId) query = query.neq('status', 'cancelled');
    }
    if (contractId) {
      query = query.eq('id', contractId);
      if (!jobId || user.role !== 'contractor')
        query = query.neq('status', 'draft');
    }
    if (status) {
      query = query.eq('status', status);
    }

    // Filter by role
    if (user.role === 'contractor') {
      query = query.eq('contractor_id', user.id);
    } else if (user.role === 'homeowner') {
      // Property-team payers are platform homeowners but may not be the
      // primary homeowner stored on the contract. Include only contracts
      // linked to jobs whose server-assigned payer_user_id is this caller.
      const { data: payerJobs, error: payerJobsError } = await serverSupabase
        .from('jobs')
        .select('id')
        .eq('payer_user_id', user.id);

      if (payerJobsError) {
        logger.error('Error fetching payer-owned job ids', payerJobsError, {
          service: 'contracts',
          userId: user.id,
        });
        throw new ForbiddenError('Unable to load your contracts');
      }

      const payerJobIds = (payerJobs ?? [])
        .map((job) => job.id)
        .filter((id): id is string => typeof id === 'string');

      if (payerJobIds.length > 0) {
        query = query.or(
          `homeowner_id.eq.${user.id},job_id.in.(${payerJobIds.join(',')})`
        );
      } else {
        query = query.eq('homeowner_id', user.id);
      }
    } else {
      throw new ForbiddenError('Invalid role');
    }

    query = query.order('created_at', { ascending: false });

    const { data: contracts, error } = await query;

    if (error) {
      logger.error('Error fetching contracts', error, {
        service: 'contracts',
        userId: user.id,
        role: user.role,
      });
      return NextResponse.json(
        {
          error: {
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Failed to fetch contracts',
          },
        },
        { status: 500 }
      );
    }

    // Derive displayed agreement fields and the signing token from one snapshot.
    const { data: reviews, error: reviewError } = await serverSupabase.rpc(
      'contract_reviews',
      { p_ids: (contracts || []).map((c) => c.id) }
    );
    if (reviewError)
      throw new InternalServerError('Could not load the agreement revision');
    const reviewById = new Map(
      (reviews || []).map(
        (r: {
          id: string;
          snapshot: {
            contract: Record<string, unknown>;
            quote: unknown;
            bid: unknown;
          };
          review_token: string;
        }) => [r.id, r]
      )
    );
    for (const row of contracts || []) {
      const review = reviewById.get(row.id) as
        | {
            snapshot: { contract: Record<string, unknown>; quote: unknown };
            review_token: string;
          }
        | undefined;
      if (!review)
        throw new InternalServerError('Agreement revision unavailable');
      Object.assign(row, review.snapshot.contract, {
        quote: review.snapshot.quote,
        review_token: review.review_token,
      });
    }

    // 2026-05-21 quote-id drift fallback: pre-2026-05-13 the
    // bid-accept flow created contracts without propagating
    // `quote_id` (and stamped a boilerplate description). Those rows
    // still know the source bid via `terms.bid_id`, so we can recover
    // the quote at read time by traversing to the bid. The DB has
    // already been backfilled, but this guard prevents the same UX
    // (empty Scope of Work + no quote breakdown) from regressing if
    // a stale code path produces another drifted row.
    const rows = (contracts || []) as Array<{
      id: string;
      description: string | null;
      quote_id: string | null;
      quote: unknown;
      terms: Record<string, unknown> | null;
    }>;
    const needsFallback = rows.filter(
      (r) => !r.quote_id && r.terms && typeof r.terms.bid_id === 'string'
    );
    if (needsFallback.length > 0) {
      const bids = (reviews || [])
        .map(
          (r: {
            snapshot: { bid: Record<string, unknown> | null; quote: unknown };
          }) =>
            r.snapshot.bid
              ? { ...r.snapshot.bid, quote: r.snapshot.quote }
              : null
        )
        .filter(Boolean);
      const bidById = new Map<string, Record<string, unknown>>(
        (bids || []).map(
          (b: Record<string, unknown>) => [b.id as string, b] as const
        )
      );
      for (const row of needsFallback) {
        const bid = bidById.get(row.terms!.bid_id as string);
        if (!bid) continue;
        // Surface the linked quote so ContractQuoteBreakdown renders.
        if (!row.quote_id && bid.quote_id) {
          row.quote_id = bid.quote_id as string;
        }
        if (!row.quote && bid.quote) {
          row.quote = bid.quote;
        }
        // Surface the contractor's bid message as the scope-of-work
        // description when the contract still carries the boilerplate.
        const proposalText = (
          (bid.message as string | null) ??
          (bid.description as string | null) ??
          ''
        )
          .toString()
          .trim();
        const looksLikeBoilerplate =
          !row.description ||
          row.description.length === 0 ||
          row.description.startsWith('Contract created from accepted bid');
        if (looksLikeBoilerplate && proposalText) {
          row.description = proposalText;
        }
      }
    }

    return NextResponse.json({ contracts: rows });
  }
);

export const POST = withApiHandler(
  { roles: ['contractor'] },
  async (request, { user }) => {
    // Validate and sanitize input using Zod schema
    const validation = await validateRequest(request, createContractSchema);
    if (validation instanceof NextResponse) return validation;
    const { data: validatedContract } = validation;

    const {
      job_id,
      title,
      description,
      amount,
      start_date,
      end_date,
      terms,
      contractor_company_name,
      contractor_license_registration,
      contractor_license_type,
      insurance_provider,
      insurance_policy_number,
      quote_id,
    } = validatedContract;

    // Verify job exists and contractor is assigned
    const { data: job, error: jobError } = await serverSupabase
      .from('jobs')
      .select('id, homeowner_id, payer_user_id, contractor_id, status, title')
      .eq('id', job_id)
      .single();

    if (jobError || !job) {
      throw new NotFoundError('Job not found');
    }

    if (job.contractor_id !== user.id) {
      throw new ForbiddenError(
        'Not authorized to create contract for this job'
      );
    }

    if (job.status !== JOB_STATUS.ASSIGNED) {
      throw new BadRequestError(
        'Job must be assigned before creating a contract'
      );
    }

    const customerIds = [job.homeowner_id, job.payer_user_id].filter(
      (id, index, ids): id is string => Boolean(id) && ids.indexOf(id) === index
    );

    // Check if a contract already exists for this job and contractor
    const { data: existingContract } = await serverSupabase
      .from('contracts')
      .select('id, status, contractor_signed_at, homeowner_signed_at, terms')
      .eq('job_id', job_id)
      .neq('status', 'cancelled')
      .eq('contractor_id', user.id)
      .maybeSingle();

    const { data: bid, error: bidError } = await serverSupabase
      .from('bids')
      .select('id, amount, quote_id')
      .eq('job_id', job_id)
      .eq('contractor_id', user.id)
      .eq('status', 'accepted')
      .maybeSingle();
    if (bidError)
      throw new InternalServerError('Could not verify the accepted price.');
    if (
      !bid ||
      !gbpMinor(amount) ||
      gbpMinor(amount) !== gbpMinor(bid.amount) ||
      (quote_id && quote_id !== bid.quote_id)
    )
      throw new BadRequestError(
        'Review the accepted bid. Agree a quote amendment before changing the price.'
      );
    const contractPayload = {
      title: title || `Contract for ${job.title || 'Job'}`,
      description: description || '',
      amount,
      start_date: start_date || null,
      end_date: end_date || null,
      terms: prepareExplicitObligations({
        ...(existingContract?.terms &&
        typeof existingContract.terms === 'object'
          ? existingContract.terms
          : {}),
        ...(terms || {}),
        bid_id: bid.id,
        ...(insurance_provider ? { insurance_provider } : {}),
        ...(insurance_policy_number ? { insurance_policy_number } : {}),
      }),
      contractor_company_name,
      contractor_license_registration,
      contractor_license_type: contractor_license_type || null,
      quote_id: bid.quote_id || null,
      status: CONTRACT_STATUS.PENDING_HOMEOWNER,
      updated_at: new Date().toISOString(),
    };

    let contract;
    let contractError;

    if (existingContract) {
      if (
        existingContract.contractor_signed_at ||
        existingContract.homeowner_signed_at
      ) {
        throw new BadRequestError('Signed contract terms cannot be edited.');
      }
      // Allow updating when contractor can still edit:
      // - draft: initial state
      // - pending_contractor: auto-created on bid acceptance, contractor fills details
      // - pending_homeowner: contractor can resend with updates
      // Block if already signed/accepted/rejected by homeowner
      if (
        !(
          [
            CONTRACT_STATUS.DRAFT,
            CONTRACT_STATUS.PENDING_CONTRACTOR,
            CONTRACT_STATUS.PENDING_HOMEOWNER,
          ] as string[]
        ).includes(existingContract.status)
      ) {
        throw new BadRequestError(
          existingContract.status === CONTRACT_STATUS.ACCEPTED
            ? 'This contract has already been signed by both parties and cannot be modified'
            : `Contract cannot be updated in current status: ${existingContract.status.replace('_', ' ')}`
        );
      }

      // Update the existing draft with contractor's details
      const result = await serverSupabase
        .from('contracts')
        .update(contractPayload)
        .eq('id', existingContract.id)
        .select(
          'id, job_id, contractor_id, homeowner_id, status, title, description, amount, start_date, end_date, terms, created_at, updated_at'
        )
        .single();

      contract = result.data;
      contractError = result.error;
    } else {
      // No contract exists — create a new one
      const result = await serverSupabase
        .from('contracts')
        .insert({
          job_id,
          contractor_id: user.id,
          homeowner_id: job.homeowner_id,
          ...contractPayload,
          created_at: new Date().toISOString(),
        })
        .select(
          'id, job_id, contractor_id, homeowner_id, status, title, description, amount, start_date, end_date, terms, created_at, updated_at'
        )
        .single();

      contract = result.data;
      contractError = result.error;
    }

    if (contractError) {
      logger.error('Error creating/updating contract', contractError, {
        service: 'contracts',
        jobId: job_id,
        contractorId: user.id,
        existingContractId: existingContract?.id,
      });
      throw new InternalServerError('Failed to create contract');
    }

    // Notify every customer responsible for the job through the service so
    // push + preference checks apply when the designated payer differs from
    // the property's primary homeowner.
    // fire alongside the in-app row. Direct `.from('notifications').
    // insert(...)` was silently skipping push — homeowners only learned
    // a contract existed from email (if enabled) or by opening the
    // app manually.
    try {
      await Promise.all(
        customerIds.map((customerId) =>
          NotificationService.createNotification({
            userId: customerId,
            type: 'contract_created',
            title: `Contract sent for ${job.title || 'your job'}`,
            message:
              'Review the agreement and sign when you are ready. Funding is a separate step after both parties sign.',
            actionUrl: `/jobs/${job_id}`,
            metadata: { jobId: job_id, contractorId: user.id },
          })
        )
      );
    } catch (notificationError) {
      logger.error('Failed to create notification', notificationError, {
        service: 'contracts',
        jobId: job_id,
        homeownerId: job.homeowner_id,
      });
    }

    // Send email notification to every customer responsible for the job.
    try {
      const { data: customerProfiles } = await serverSupabase
        .from('profiles')
        .select('id, first_name, last_name, email')
        .in('id', customerIds);

      if (customerProfiles?.length) {
        const { data: contractorProfile } = await serverSupabase
          .from('profiles')
          .select('first_name, last_name, company_name')
          .eq('id', user.id)
          .single();

        const contractorDisplayName = contractorProfile
          ? contractorProfile.company_name ||
            `${contractorProfile.first_name || ''} ${contractorProfile.last_name || ''}`.trim() ||
            'Your contractor'
          : 'Your contractor';

        const baseUrl =
          process.env.NEXT_PUBLIC_APP_URL ||
          (process.env.VERCEL_URL
            ? `https://${process.env.VERCEL_URL}`
            : 'https://mintenance.com');

        await Promise.all(
          customerProfiles
            .filter((profile) => profile.email)
            .map((profile) =>
              EmailService.sendContractNotification(profile.email!, {
                homeownerName: profile.first_name || 'Homeowner',
                contractorName: contractorDisplayName,
                jobTitle: job.title || 'your job',
                contractAmount: amount,
                viewUrl: `${baseUrl}/jobs/${job_id}#contract-section`,
              })
            )
        );
      }
    } catch (emailError) {
      logger.error('Failed to send contract email notification', emailError, {
        service: 'contracts',
        jobId: job_id,
      });
    }

    // Create a message in the chat history for both parties to see
    try {
      const contractMessageText = `📋 New contract submitted: £${amount.toLocaleString()}\n\n${title || `Contract for ${job.title || 'your job'}`}${description ? `\n\n${description}` : ''}`;

      logger.info('Creating contract message', {
        service: 'contracts',
        jobId: job_id,
        senderId: user.id,
        receiverId: job.homeowner_id,
        messageType: 'system',
        messageLength: contractMessageText.length,
      });

      // Find or create message_thread for this job
      let { data: threadData } = await serverSupabase
        .from('message_threads')
        .select('id')
        .eq('job_id', job_id)
        .single();

      if (!threadData) {
        const { data: newThread } = await serverSupabase
          .from('message_threads')
          .insert({
            job_id: job_id,
            participant_ids: [user.id, ...customerIds],
            last_message_at: new Date().toISOString(),
          })
          .select('id')
          .single();
        threadData = newThread;
      }

      if (!threadData) {
        logger.error(
          'Failed to find or create message thread for contract message',
          {
            service: 'contracts',
            jobId: job_id,
          }
        );
        throw new Error('Failed to create message thread');
      }

      // Update thread timestamp so conversation appears recent
      await serverSupabase
        .from('message_threads')
        .update({ last_message_at: new Date().toISOString() })
        .eq('id', threadData.id);

      // 2026-05-23 audit: messages live schema requires job_id +
      // receiver_id at the top level and has no thread_id / read_by /
      // metadata columns. The previous payload silently failed every
      // contract creation's accompanying chat notification — the
      // contract was committed but the homeowner never saw the
      // "📋 New contract submitted" system message in their inbox.
      // contract_id used to ride along in `metadata` for client-side
      // lookup; it's now dropped (the chat client can find the
      // contract via job_id + message timing — both are 1:1 with the
      // contract here).
      let messageInserted = false;
      let insertedMessageId: string | null = null;

      try {
        for (const customerId of customerIds) {
          const { data: insertedMessage, error: msgError } =
            await serverSupabase
              .from('messages')
              .insert({
                job_id,
                sender_id: user.id,
                receiver_id: customerId,
                content: contractMessageText,
                message_type: 'system',
                read: false,
              })
              .select('id, message_type, created_at')
              .single();

          if (msgError) {
            logger.error('Failed to create contract message', msgError, {
              service: 'contracts',
              jobId: job_id,
              receiverId: customerId,
              errorCode: msgError.code,
            });
            continue;
          }

          messageInserted = true;
          insertedMessageId ||= insertedMessage?.id || null;
          logger.info('Contract message created successfully', {
            service: 'contracts',
            messageId: insertedMessage?.id,
            receiverId: customerId,
            messageType: insertedMessage?.message_type,
            createdAt: insertedMessage?.created_at,
          });
        }
      } catch (msgError: unknown) {
        logger.error('Failed to create contract message', msgError, {
          service: 'contracts',
          jobId: job_id,
        });
      }

      // Update job's updated_at so it appears at the top of messages list
      if (messageInserted) {
        await serverSupabase
          .from('jobs')
          .update({ updated_at: new Date().toISOString() })
          .eq('id', job_id);
        logger.info('Job updated_at timestamp updated for contract message', {
          service: 'contracts',
          jobId: job_id,
          messageId: insertedMessageId,
        });
      } else {
        logger.warn(
          'Contract message was not inserted, but contract creation succeeded',
          {
            service: 'contracts',
            jobId: job_id,
          }
        );
      }
    } catch (messageError) {
      logger.error('Failed to create contract message', messageError, {
        service: 'contracts',
        jobId: job_id,
      });
    }

    return NextResponse.json({ contract }, { status: 201 });
  }
);

export const PUT = withApiHandler({}, async (request, { user }) => {
  const searchParams = request.nextUrl.searchParams;
  const contractId = searchParams.get('id');

  if (!contractId) {
    throw new BadRequestError('Contract ID required');
  }

  // Verify contract exists and user has permission
  const { data: contract, error: contractError } = await serverSupabase
    .from('contracts')
    .select(
      'id, job_id, contractor_id, homeowner_id, title, description, amount, status, start_date, end_date, terms, created_at, updated_at, contractor_signed_at, homeowner_signed_at'
    )
    .eq('id', contractId)
    .single();

  if (contractError || !contract) {
    throw new NotFoundError('Contract not found');
  }

  const canEdit =
    (user.role === 'contractor' && contract.contractor_id === user.id) ||
    (user.role === 'homeowner' && contract.homeowner_id === user.id);

  if (!canEdit) {
    throw new ForbiddenError('Not authorized to edit this contract');
  }

  if (contract.contractor_signed_at || contract.homeowner_signed_at) {
    throw new BadRequestError('Signed contract terms cannot be edited.');
  }

  // Can only edit if status is draft or pending
  if (
    !(
      [
        CONTRACT_STATUS.DRAFT,
        CONTRACT_STATUS.PENDING_CONTRACTOR,
        CONTRACT_STATUS.PENDING_HOMEOWNER,
      ] as string[]
    ).includes(contract.status)
  ) {
    throw new BadRequestError('Contract cannot be edited in current status');
  }

  // Validate and sanitize input using Zod schema
  const updateValidation = await validateRequest(request, updateContractSchema);
  if (updateValidation instanceof NextResponse) return updateValidation;
  const { data: validatedUpdate } = updateValidation;

  const updateData: ContractUpdateData = {
    updated_at: new Date().toISOString(),
  };

  if (validatedUpdate.title !== undefined)
    updateData.title = validatedUpdate.title;
  if (validatedUpdate.description !== undefined)
    updateData.description = validatedUpdate.description;
  if (
    validatedUpdate.amount !== undefined &&
    gbpMinor(validatedUpdate.amount) !== gbpMinor(contract.amount)
  )
    throw new BadRequestError(
      'Agree a quote amendment before changing the price.'
    );
  if (validatedUpdate.start_date !== undefined)
    updateData.start_date = validatedUpdate.start_date || null;
  if (validatedUpdate.end_date !== undefined)
    updateData.end_date = validatedUpdate.end_date || null;
  if (validatedUpdate.terms !== undefined)
    updateData.terms = validatedUpdate.terms as ContractTerms;

  // Update status based on who is editing
  if (
    user.role === 'contractor' &&
    contract.status === CONTRACT_STATUS.PENDING_HOMEOWNER
  ) {
    updateData.status = CONTRACT_STATUS.PENDING_HOMEOWNER;
  } else if (
    user.role === 'homeowner' &&
    contract.status === CONTRACT_STATUS.PENDING_CONTRACTOR
  ) {
    updateData.status = CONTRACT_STATUS.PENDING_CONTRACTOR;
  }

  const { data: updatedContract, error: updateError } = await serverSupabase
    .from('contracts')
    .update(updateData)
    .eq('id', contractId)
    .select(
      'id, job_id, contractor_id, homeowner_id, status, title, description, amount, start_date, end_date, terms, contractor_signed_at, homeowner_signed_at, created_at, updated_at'
    )
    .single();

  if (updateError) {
    logger.error('Error updating contract', updateError, {
      service: 'contracts',
      contractId,
      userId: user.id,
    });
    throw new InternalServerError('Failed to update contract');
  }

  return NextResponse.json({ contract: updatedContract });
});
