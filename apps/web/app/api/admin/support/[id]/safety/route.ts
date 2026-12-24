import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { serverSupabase as db } from '@/lib/api/supabaseServer';
import { parseInput } from '@/lib/services/support/SupportService';
import {
  ConflictError,
  ForbiddenError,
  InternalServerError,
} from '@/lib/errors/api-error';

export const GET = withApiHandler(
  { roles: ['admin'], requireDbAdmin: true, csrf: false },
  async (_req, { user, params }) => {
    const id = parseInput(z.string().uuid(), params.id);
    const { data: ticket, error: readError } = await db
      .from('support_tickets')
      .select('assigned_to')
      .eq('id', id)
      .maybeSingle();
    if (readError || ticket?.assigned_to !== user.id)
      throw new ForbiddenError('Assignment required.');
    const { data: r, error } = await db
      .from('safety_reports')
      .select(
        'ticket_id,appeal_ticket_id,reason,author_id,reporter_id,kind,evidence,decision,appeal_decision,decided_by'
      )
      .or(`ticket_id.eq.${id},appeal_ticket_id.eq.${id}`)
      .maybeSingle();
    if (error) throw new InternalServerError('Safety report unavailable.');
    if (!r) return NextResponse.json({ report: null });
    const appeal = r.appeal_ticket_id === id;
    if (
      r.author_id === user.id ||
      r.reporter_id === user.id ||
      (appeal && r.decided_by === user.id)
    )
      throw new ForbiddenError('Assign to an independent reviewer.');
    const e = r.evidence as Record<string, unknown>;
    return NextResponse.json({
      report: {
        appeal,
        decision: r.decision,
        resolved: !!(appeal ? r.appeal_decision : r.decision),
        kind: r.kind,
        reason: r.reason,
        text:
          r.kind === 'message'
            ? e.content
            : r.kind === 'reply'
              ? e.response
              : e.comment,
        rating: r.kind === 'review' ? e.rating : null,
        hasAttachment: r.kind === 'message' && !!e.attachment_url,
      },
    });
  }
);
const decision = z
  .object({
    revision: z.number().int().positive(),
    action: z.enum(['escalate', 'removed', 'retained', 'upheld', 'reversed']),
    reason: z.string().trim().min(10).max(500),
  })
  .strict();
export const POST = withApiHandler(
  {
    roles: ['admin'],
    requireDbAdmin: true,
    requireMfaVerifiedWithinMinutes: 15,
    logActivity: {
      actionType: 'safety_decision',
      category: 'communication',
      targetType: 'support_ticket',
    },
  },
  async (req, { user, params }) => {
    const id = parseInput(z.string().uuid(), params.id);
    const input = parseInput(decision, await req.json());
    const { error } = await db.rpc('moderate_safety_report', {
      p_ticket: id,
      p_admin: user.id,
      p_revision: input.revision,
      p_action: input.action,
      p_reason: input.reason,
    });
    if (error?.code === '42501')
      throw new ForbiddenError('An independent administrator is required.');
    if (error?.code === '23514')
      throw new ConflictError(
        'Check assignment and content. Escalate if the item has changed.'
      );
    if (error)
      throw new InternalServerError(
        'Could not record the moderation decision.'
      );
    return NextResponse.json({ success: true });
  }
);
