/**
 * Invoice Management API
 * Handles invoice creation, updates, and submission for contractors
 */

import { NextResponse } from 'next/server';
import {
  serverSupabase,
  createRequestScopedClient,
} from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { validateRequest } from '@/lib/validation/validator';
import {
  createInvoiceSchema,
  updateInvoiceSchema,
} from '@/lib/validation/schemas';
import {
  BadRequestError,
  NotFoundError,
  InternalServerError,
  ForbiddenError,
} from '@/lib/errors/api-error';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { EmailService } from '@/lib/email-service';
import { NotificationService } from '@/lib/services/notifications/NotificationService';

// Generate invoice number
async function generateInvoiceNumber(contractorId: string): Promise<string> {
  const year = new Date().getFullYear();
  const { data, error } = await serverSupabase
    .from('invoices')
    .select('invoice_number')
    .eq('contractor_id', contractorId)
    .like('invoice_number', `INV-${year}-%`)
    .order('invoice_number', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new InternalServerError('Failed to allocate invoice number');

  // Counting rows can reuse an existing number when a draft was deleted.
  const lastNumber = Number(data?.invoice_number?.split('-').at(-1) ?? 0);
  const nextNumber = Number.isSafeInteger(lastNumber) ? lastNumber + 1 : 1;
  return `INV-${year}-${nextNumber.toString().padStart(5, '0')}`;
}

// Calculate invoice totals
function calculateTotals(
  lineItems: { quantity: number; unit_price: number }[],
  taxRate: number
) {
  const subtotal = lineItems.reduce((sum: number, item) => {
    const amount = item.quantity * item.unit_price;
    return sum + amount;
  }, 0);

  const taxAmount = (subtotal * taxRate) / 100;
  const totalAmount = subtotal + taxAmount;

  return {
    subtotal: Math.round(subtotal * 100) / 100,
    taxAmount: Math.round(taxAmount * 100) / 100,
    totalAmount: Math.round(totalAmount * 100) / 100,
  };
}

// audit-17 P2: shared notify-homeowner helper for POST + PATCH paths.
async function notifyHomeownerOfInvoice(
  invoice: Record<string, unknown>
): Promise<void> {
  const jobId = invoice.job_id as string | null | undefined;
  if (!jobId) return;
  const { data: job } = await serverSupabase
    .from('jobs')
    .select('homeowner_id')
    .eq('id', jobId)
    .single();
  if (!job) return;
  const total = Number(invoice.total_amount ?? 0);
  const fmtAmount = `£${total.toLocaleString('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  await NotificationService.createNotification({
    userId: job.homeowner_id,
    type: 'invoice_received',
    title: `${fmtAmount} invoice — ${invoice.title}`,
    message: `Open ${invoice.invoice_number} to review the line items and pay.`,
    actionUrl: `/jobs/${jobId}`,
    metadata: {
      invoice_id: invoice.id,
      invoice_number: invoice.invoice_number,
      amount: total,
    },
  });
}

// Send invoice notification email to the client using the platform email service
async function sendInvoiceEmail(
  invoice: Record<string, unknown>,
  contractor: Record<string, unknown>
): Promise<boolean> {
  const clientEmail = invoice.client_email as string;
  if (!clientEmail) {
    logger.warn('No client email on invoice, skipping email send', {
      invoiceId: invoice.id,
    });
    return false;
  }

  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL || 'https://www.mintenance.co.uk';
  const contractorName =
    ((contractor as Record<string, unknown>).full_name as string) ||
    ((contractor as Record<string, unknown>).name as string) ||
    'Your contractor';

  const emailSent = await EmailService.sendInvoiceNotificationEmail(
    clientEmail,
    {
      clientName: (invoice.client_name as string) || 'there',
      contractorName,
      invoiceNumber: invoice.invoice_number as string,
      title: (invoice.title as string) || 'Services rendered',
      totalAmount: invoice.total_amount as number,
      dueDate: invoice.due_date as string,
      viewUrl: `${baseUrl}/invoices/${invoice.id as string}`,
    }
  );

  if (emailSent) logger.info('Invoice email sent', { invoiceId: invoice.id });
  return emailSent;
}

/**
 * GET /api/contractor/invoices
 * Fetch contractor's invoices with pagination and filters
 */
export const GET = withApiHandler(
  { roles: ['contractor'], rateLimit: { maxRequests: 30 } },
  async (request, { user }) => {
    // Use RLS-enforced client for user-scoped reads; fall back to service role
    const userDb = createRequestScopedClient(request) ?? serverSupabase;

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const jobId = searchParams.get('jobId');
    const periodStart = searchParams.get('period_start');
    const periodEnd = searchParams.get('period_end');
    const requestedLimit = Number.parseInt(
      searchParams.get('limit') || '50',
      10
    );
    const requestedOffset = Number.parseInt(
      searchParams.get('offset') || '0',
      10
    );
    const limit = Number.isFinite(requestedLimit)
      ? Math.min(Math.max(requestedLimit, 1), 100)
      : 50;
    const offset = Number.isFinite(requestedOffset)
      ? Math.min(Math.max(requestedOffset, 0), 100_000)
      : 0;

    let query = userDb
      .from('invoices')
      .select('*', { count: 'exact' })
      .eq('contractor_id', user.id)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (status) {
      // Support comma-separated statuses (e.g. "sent,overdue")
      const statuses = status
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (statuses.length === 1) {
        query = query.eq('status', statuses[0]);
      } else if (statuses.length > 1) {
        query = query.in('status', statuses);
      }
    }

    if (jobId) {
      query = query.eq('job_id', jobId);
    }

    if (periodStart) {
      query = query.gte('created_at', periodStart);
    }

    if (periodEnd) {
      query = query.lte('created_at', periodEnd);
    }

    const { data: invoices, count, error } = await query;

    if (error) {
      logger.error('Error fetching invoices', error);
      throw new InternalServerError('Failed to fetch invoices');
    }

    return NextResponse.json({
      invoices: invoices || [],
      total: count || 0,
      limit,
      offset,
    });
  }
);

/**
 * POST /api/contractor/invoices
 * Create a new invoice
 */
export const POST = withApiHandler(
  { roles: ['contractor'], rateLimit: { maxRequests: 30 } },
  async (request, { user }) => {
    // Use RLS-enforced client for user-scoped operations; fall back to service role
    const userDb = createRequestScopedClient(request) ?? serverSupabase;
    // Validate and sanitize input using Zod schema
    const invoiceValidation = await validateRequest(
      request,
      createInvoiceSchema
    );
    if (invoiceValidation instanceof NextResponse) return invoiceValidation;
    const validatedData = invoiceValidation.data;

    // A contractor may create an invoice without a platform job, but when a
    // job ID is supplied it must belong to the authenticated contractor. The
    // invoice is later used to notify the job's homeowner; accepting an
    // arbitrary UUID here would let one contractor attach invoices to another
    // contractor's job and send unsolicited payment requests.
    if (validatedData.jobId) {
      const { data: job, error: jobError } = await serverSupabase
        .from('jobs')
        .select('id, contractor_id')
        .eq('id', validatedData.jobId)
        .maybeSingle();

      if (jobError) {
        logger.error('Failed to verify invoice job ownership', jobError, {
          service: 'invoices',
          contractorId: user.id,
          jobId: validatedData.jobId,
        });
        throw new InternalServerError('Could not verify the linked job');
      }

      if (!job) {
        throw new NotFoundError('Linked job not found');
      }

      if (job.contractor_id !== user.id) {
        logger.warn('Contractor attempted to invoice an unassigned job', {
          service: 'invoices',
          contractorId: user.id,
          jobId: validatedData.jobId,
        });
        throw new ForbiddenError(
          'You can only create invoices for jobs assigned to you'
        );
      }
    }

    // 2026-04-30 audit P0-1 follow-up: when mobile sends a clientId
    // (FK into contractor_clients), resolve the name/email here rather
    // than forcing the client to duplicate the lookup. Falls back to
    // the explicit clientName/clientEmail fields used by web flows.
    let resolvedClientName: string | null = validatedData.clientName ?? null;
    let resolvedClientEmail: string | null = validatedData.clientEmail ?? null;
    let resolvedClientPhone: string | null = validatedData.clientPhone ?? null;
    let resolvedClientAddress: string | null =
      validatedData.clientAddress ?? null;

    if (validatedData.clientId) {
      const { data: client } = await serverSupabase
        .from('contractor_clients')
        .select('first_name, last_name, company_name, email, phone, address')
        .eq('id', validatedData.clientId)
        .eq('contractor_id', user.id)
        .maybeSingle();

      if (!client) {
        return NextResponse.json(
          { error: 'Client not found or not yours' },
          { status: 400 }
        );
      }

      const c = client as {
        first_name: string | null;
        last_name: string | null;
        company_name: string | null;
        email: string | null;
        phone: string | null;
        address: string | null;
      };
      const nameFromClient =
        c.company_name?.trim() ||
        [c.first_name, c.last_name].filter(Boolean).join(' ').trim();
      if (!resolvedClientName) resolvedClientName = nameFromClient || 'Client';
      if (!resolvedClientEmail) resolvedClientEmail = c.email ?? null;
      if (!resolvedClientPhone) resolvedClientPhone = c.phone;
      if (!resolvedClientAddress) resolvedClientAddress = c.address;
    }

    if (!resolvedClientName) {
      return NextResponse.json(
        { error: 'clientName or clientId is required' },
        { status: 400 }
      );
    }

    // Calculate totals (taxRate defaults to 20 via schema validation)
    const { subtotal, taxAmount, totalAmount } = calculateTotals(
      validatedData.lineItems,
      validatedData.taxRate ?? 20
    );

    // Generate invoice number
    const invoiceNumber = await generateInvoiceNumber(user.id);

    // Calculate due date if not provided (default 30 days)
    const dueDate = validatedData.dueDate
      ? new Date(validatedData.dueDate)
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    // Prepare invoice data
    const invoiceData = {
      contractor_id: user.id,
      job_id: validatedData.jobId || null,
      quote_id: validatedData.quoteId || null,
      client_id: validatedData.clientId || null,
      invoice_number: invoiceNumber,
      client_name: resolvedClientName,
      client_email: resolvedClientEmail,
      client_phone: resolvedClientPhone,
      client_address: resolvedClientAddress,
      title: validatedData.title,
      description: validatedData.description || null,
      line_items: validatedData.lineItems,
      subtotal,
      tax_rate: validatedData.taxRate,
      tax_amount: taxAmount,
      total_amount: totalAmount,
      payment_terms: validatedData.paymentTerms,
      notes: validatedData.notes || null,
      invoice_date: new Date().toISOString(),
      due_date: dueDate.toISOString(),
      status: validatedData.status,
      sent_at:
        validatedData.status === 'sent' ? new Date().toISOString() : null,
    };

    // Create invoice in database
    const { data: invoice, error } = await userDb
      .from('invoices')
      .insert(invoiceData)
      .select()
      .single();

    if (error) {
      logger.error('Error creating invoice', error);
      throw new InternalServerError('Failed to create invoice');
    }

    // If status is 'sent', send email notification + homeowner push.
    if (validatedData.status === 'sent' && invoice) {
      try {
        await sendInvoiceEmail(invoice, user);
        await notifyHomeownerOfInvoice(invoice);
      } catch (emailError) {
        logger.error('Error sending invoice email', emailError);
        // Don't fail the request if email fails
      }
    }

    logger.info('Invoice created successfully', {
      invoiceId: invoice.id,
      invoiceNumber,
      contractorId: user.id,
      status: validatedData.status,
    });

    return NextResponse.json(
      {
        success: true,
        invoice,
        message:
          validatedData.status === 'sent'
            ? 'Invoice sent successfully'
            : 'Invoice saved as draft',
      },
      { status: 201 }
    );
  }
);

/**
 * PATCH /api/contractor/invoices?id=xxx
 * Update an existing invoice
 */
export const PATCH = withApiHandler(
  { roles: ['contractor'], rateLimit: { maxRequests: 30 } },
  async (request, { user }) => {
    // Use RLS-enforced client for user-scoped operations; fall back to service role
    const userDb = createRequestScopedClient(request) ?? serverSupabase;

    const { searchParams } = new URL(request.url);
    const invoiceId = searchParams.get('id');

    if (!invoiceId) {
      throw new BadRequestError('Invoice ID is required');
    }

    // Validate and sanitize input using Zod schema
    const patchValidation = await validateRequest(request, updateInvoiceSchema);
    if (patchValidation instanceof NextResponse) return patchValidation;
    const validatedPatchData = patchValidation.data;

    // Check if invoice belongs to contractor
    const { data: existingInvoice } = await userDb
      .from('invoices')
      .select(
        'contractor_id, status, sent_at, total_amount, line_items, tax_rate, client_email'
      )
      .eq('id', invoiceId)
      .single();

    if (!existingInvoice || existingInvoice.contractor_id !== user.id) {
      throw new NotFoundError('Invoice not found');
    }

    // Don't allow editing paid invoices
    if (existingInvoice.status === 'paid') {
      throw new BadRequestError('Cannot edit paid invoices');
    }

    const {
      lineItems,
      taxRate,
      clientName,
      clientEmail,
      clientAddress,
      dueDate,
      paymentTerms,
      reminder,
      ...fields
    } = validatedPatchData;
    const editingDraft =
      lineItems !== undefined ||
      taxRate !== undefined ||
      clientName !== undefined ||
      clientEmail !== undefined;
    if (editingDraft && existingInvoice.status !== 'draft')
      throw new BadRequestError('Only drafts can be edited');
    const updateData: Record<string, unknown> = {
      ...fields,
      ...(lineItems !== undefined && { line_items: lineItems }),
      ...(taxRate !== undefined && { tax_rate: taxRate }),
      ...(clientName !== undefined && { client_name: clientName }),
      ...(clientEmail !== undefined && { client_email: clientEmail }),
      ...(clientAddress !== undefined && { client_address: clientAddress }),
      ...(dueDate !== undefined && { due_date: dueDate }),
      ...(paymentTerms !== undefined && { payment_terms: paymentTerms }),
      updated_at: new Date().toISOString(),
    };
    if (lineItems !== undefined || taxRate !== undefined) {
      const totals = calculateTotals(
        lineItems ?? existingInvoice.line_items ?? [],
        taxRate ?? existingInvoice.tax_rate ?? 0
      );
      Object.assign(updateData, {
        subtotal: totals.subtotal,
        tax_amount: totals.taxAmount,
        total_amount: totals.totalAmount,
      });
    }

    // 2026-05-23 audit-17 P2: draft → sent stamps sent_at and fires
    // sendInvoiceEmail + invoice_received (was POST-only).
    const isSendTransition =
      existingInvoice.status !== 'sent' && validatedPatchData.status === 'sent';
    if (isSendTransition && !updateData.sent_at) {
      updateData.sent_at = new Date().toISOString();
    }

    const isReminderRequest = reminder === true;
    if (
      isReminderRequest &&
      !['sent', 'overdue', 'partial'].includes(existingInvoice.status)
    ) {
      throw new BadRequestError('Reminders require an outstanding invoice');
    }
    if (
      (isSendTransition || isReminderRequest) &&
      !(clientEmail ?? existingInvoice.client_email)
    ) {
      throw new BadRequestError('A client email is required');
    }

    // Update invoice
    const { data: invoice, error } = await userDb
      .from('invoices')
      .update(updateData)
      .eq('contractor_id', user.id)
      .eq('status', existingInvoice.status)
      .eq('id', invoiceId)
      .select()
      .single();

    if (error) {
      logger.error('Error updating invoice', error);
      throw new InternalServerError('Failed to update invoice');
    }

    let emailSent: boolean | undefined;
    if ((isSendTransition || isReminderRequest) && invoice) {
      emailSent = false;
      try {
        emailSent = await sendInvoiceEmail(invoice, user);
        await notifyHomeownerOfInvoice(invoice);
      } catch (sendErr) {
        logger.error(
          'Error firing invoice send side-effects on PATCH',
          sendErr
        );
      }
    }

    const message =
      emailSent === false
        ? 'Invoice updated but email delivery failed'
        : isReminderRequest
          ? 'Reminder sent'
          : isSendTransition
            ? 'Invoice sent successfully'
            : 'Invoice updated successfully';
    return NextResponse.json({ success: true, invoice, message, emailSent });
  }
);

/**
 * DELETE /api/contractor/invoices?id=xxx
 * Remove an invoice (draft/sent only)
 */
export const DELETE = withApiHandler(
  { roles: ['contractor'], rateLimit: { maxRequests: 30 } },
  async (request, { user }) => {
    // Use RLS-enforced client for user-scoped operations; fall back to service role
    const userDb = createRequestScopedClient(request) ?? serverSupabase;

    const { searchParams } = new URL(request.url);
    const invoiceId = searchParams.get('id');
    if (!invoiceId) {
      throw new BadRequestError('Invoice ID is required');
    }

    const { data: existing } = await userDb
      .from('invoices')
      .select('id, contractor_id, status')
      .eq('id', invoiceId)
      .eq('contractor_id', user.id)
      .single();

    if (!existing) {
      throw new NotFoundError('Invoice not found');
    }

    if (existing.status === 'paid') {
      throw new BadRequestError('Cannot delete paid invoices');
    }

    const { error } = await userDb
      .from('invoices')
      .delete()
      .eq('id', invoiceId)
      .eq('contractor_id', user.id);

    if (error) {
      logger.error('Error deleting invoice', error);
      throw new InternalServerError('Failed to delete invoice');
    }

    logger.info('Invoice deleted', { invoiceId, contractorId: user.id });
    return NextResponse.json({ success: true });
  }
);
