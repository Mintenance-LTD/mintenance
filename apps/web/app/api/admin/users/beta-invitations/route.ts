import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { serverSupabase } from '@/lib/api/supabaseServer';
import {
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
} from '@/lib/errors/api-error';
import { AdminActivityLogger } from '@/lib/services/admin/AdminActivityLogger';
import { validateRequest } from '@/lib/validation/validator';

const invitation = z
  .object({
    email: z.string().trim().max(320).email().toLowerCase(),
    action: z.enum(['issue', 'revoke']),
  })
  .strict();

export const POST = withApiHandler(
  {
    roles: ['admin'],
    requireDbAdmin: true,
    requireMfaVerifiedWithinMinutes: 15,
    rateLimit: { maxRequests: 10, windowMs: 60_000 },
  },
  async (request, { user }) => {
    const parsed = await validateRequest(request, invitation);
    if (parsed instanceof NextResponse) return parsed;
    const { email, action } = parsed.data;
    const { data, error } = await serverSupabase.rpc('manage_beta_invitation', {
      p_email: email,
      p_action: action,
      p_admin: user.id,
    });
    if (error?.code === '42501') throw new ForbiddenError();
    if (error?.code === '23505')
      throw new ConflictError(
        'An account or current invitation already exists.'
      );
    if (error?.code === 'P0002')
      throw new NotFoundError('No active invitation for this address.');
    const id = z.string().uuid().safeParse(data);
    if (error || !id.success)
      throw new InternalServerError('Could not update the invitation.');

    await AdminActivityLogger.logFromRequest(
      request,
      user.id,
      action + '_beta_invitation',
      'user_management',
      action === 'issue' ? 'Beta invitation issued' : 'Beta invitation revoked',
      'beta_invitation',
      id.data
    );
    return NextResponse.json(
      {
        success: true,
        message:
          action === 'issue'
            ? 'Invitation queued for email delivery. It expires in seven days.'
            : 'Invitation revoked. Any copy already sent will no longer work.',
      },
      { status: action === 'issue' ? 201 : 200 }
    );
  }
);
