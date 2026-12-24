import { readExportCore, exportScope } from '@/lib/privacy/read-export-core';
import { NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { sanitizeEmail } from '@/lib/sanitizer';
import { validateRequest } from '@/lib/validation/validator';
import { gdprEmailSchema } from '@/lib/validation/schemas';
import { logger } from '@mintenance/shared';
import { BadRequestError, InternalServerError } from '@/lib/errors/api-error';
import { withApiHandler } from '@/lib/api/with-api-handler';

export const POST = withApiHandler(
  { rateLimit: { maxRequests: 30 } },
  async (request, { user }) => {
    const validation = await validateRequest(request, gdprEmailSchema);
    if ('headers' in validation) return validation;

    const { email } = validation.data;

    let sanitizedEmail: string;
    try {
      sanitizedEmail = sanitizeEmail(email);
    } catch {
      logger.warn('Invalid email format in export request', {
        service: 'gdpr',
        userId: user.id,
        email: email.substring(0, 3) + '***',
      });
      throw new BadRequestError('Invalid email format');
    }

    if (sanitizedEmail !== user.email) {
      logger.warn('Email mismatch in export request', {
        service: 'gdpr',
        userId: user.id,
        providedEmail: email.substring(0, 3) + '***',
      });
      throw new BadRequestError('Email does not match your account');
    }

    const { data: requestId, error } = await serverSupabase.rpc(
      'start_synchronous_portability_export',
      { p_user_id: user.id }
    );
    if (error)
      throw new InternalServerError(
        'Export unavailable. Please try again later.'
      );
    if (!requestId)
      throw new BadRequestError(
        'An export is already running. Retry after 15 minutes or contact admin@mintenance.co.uk.'
      );
    const updateRequest = (status: 'completed' | 'rejected') =>
      serverSupabase
        .from('dsr_requests')
        .update({
          status,
          completed_at: new Date().toISOString(),
          notes:
            status === 'completed'
              ? 'Selected account export generated'
              : 'Synchronous export interrupted. Retry permitted.',
        })
        .eq('id', requestId)
        .eq('user_id', user.id)
        .eq('request_type', 'portability')
        .eq('status', 'pending')
        .eq('notes', 'self-service-portability-v1')
        .select('id')
        .single();
    try {
      const snapshot = await readExportCore(user.id);
      const response = NextResponse.json(
        {
          message: 'Account export generated',
          request_id: requestId,
          data: {
            user_id: user.id,
            export_date: new Date().toISOString(),
            scope: exportScope,
            data: { users: [snapshot.profile], ...snapshot.data },
          },
        },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );
      const completion = await updateRequest('completed');
      if (completion.error || completion.data?.id !== requestId)
        throw new Error('Unable to confirm generation');
      return response;
    } catch {
      // A lost completion response must never overwrite a successful or
      // manually reviewed request. A lost cleanup also expires on retry.
      try {
        const cleanup = await updateRequest('rejected');
        if (cleanup.error) throw new Error('Lease release not confirmed');
      } catch {
        logger.warn('Portability request needs lease reconciliation', {
          service: 'gdpr',
          requestId,
        });
      }
      throw new InternalServerError(
        'Your complete export is unavailable. Retry in 15 minutes or contact admin@mintenance.co.uk.'
      );
    }
  }
);
