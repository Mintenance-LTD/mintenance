import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { parseInput } from '@/lib/services/support/SupportService';
import {
  ConflictError,
  ForbiddenError,
  InternalServerError,
} from '@/lib/errors/api-error';

const classification = z
  .object({
    revision: z.number().int().positive(),
    decision: z.enum(['stop', 'reviewed_settlement']),
    reason: z.string().trim().min(10).max(500),
  })
  .strict();

export const POST = withApiHandler(
  {
    roles: ['admin'],
    requireDbAdmin: true,
    requireMfaVerifiedWithinMinutes: 15,
    logActivity: {
      actionType: 'cancellation_classified',
      category: 'communication',
      targetType: 'support_ticket',
    },
  },
  async (req, { user, params }) => {
    const ticket = parseInput(z.string().uuid(), params.id);
    const input = parseInput(classification, await req.json());
    const { error } = await serverSupabase.rpc('classify_cancellation', {
      p_ticket: ticket,
      p_admin: user.id,
      p_revision: input.revision,
      p_decision: input.decision,
      p_reason: input.reason,
    });
    if (error?.code === '42501')
      throw new ForbiddenError('An active administrator is required.');
    if (error?.code === '23514')
      throw new ConflictError(
        'Reopen the current case and check assignment and decision before continuing.'
      );
    if (error)
      throw new InternalServerError('Could not record cancellation decision.');
    return NextResponse.json({ decision: input.decision });
  }
);
