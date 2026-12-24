import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  safetyActionSchema,
  safetyHistorySchema,
} from '@mintenance/api-contracts';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { serverSupabase as db } from '@/lib/api/supabaseServer';
import { parseInput } from '@/lib/services/support/SupportService';
import {
  BadRequestError,
  NotFoundError,
  InternalServerError,
} from '@/lib/errors/api-error';

export const GET = withApiHandler({ csrf: false }, async (req, { user }) => {
  const peer = new URL(req.url).searchParams.get('peerId');
  if (peer) {
    const id = parseInput(z.string().uuid(), peer);
    const { data, error } = await db
      .from('contact_blocks')
      .select('blocked_id')
      .eq('blocker_id', user.id)
      .eq('blocked_id', id)
      .maybeSingle();
    if (error)
      throw new InternalServerError('Contact preferences unavailable.');
    return NextResponse.json({ blocked: !!data });
  }
  // Do not disclose reporter identity, internal notes or the existence of
  // dismissed allegations to the content author.
  const { data, error } = await db
    .from('safety_reports')
    .select(
      'id,kind,author_id,reporter_id,decision,decided_at,appeal_ticket_id,appeal_decision'
    )
    .or(
      `reporter_id.eq.${user.id},and(author_id.eq.${user.id},decision.eq.removed)`
    )
    .not('decision', 'is', null)
    .order('decided_at', { ascending: false })
    .limit(100);
  if (error) throw new InternalServerError('Safety history unavailable.');
  return NextResponse.json(
    safetyHistorySchema.parse({
      reports: (data ?? []).map((r) => ({
        id: r.id,
        kind: r.kind,
        date: r.decided_at,
        decision: r.decision,
        appeal: r.appeal_decision ?? (r.appeal_ticket_id ? 'pending' : null),
        canAppeal:
          !r.appeal_ticket_id &&
          (r.decision === 'removed' ? r.author_id : r.reporter_id) === user.id,
      })),
    })
  );
});

export const POST = withApiHandler(
  { rateLimit: { maxRequests: 20 } },
  async (req, { user }) => {
    const input = parseInput(safetyActionSchema, await req.json());
    const { data, error } =
      input.action === 'block'
        ? await db.rpc('set_contact_block', {
            p_actor: user.id,
            p_peer: input.peerId,
            p_job: input.jobId,
            p_block: input.blocked,
          })
        : input.action === 'report'
          ? await db.rpc('report_safety_content', {
              p_actor: user.id,
              p_kind: input.kind,
              p_subject: input.subjectId,
              p_reason: input.reason,
              p_details: input.details,
            })
          : await db.rpc('appeal_safety_decision', {
              p_actor: user.id,
              p_report: input.reportId,
              p_details: input.details,
            });
    if (error?.code === '42501')
      throw new NotFoundError(
        'This content, conversation or appeal is unavailable.'
      );
    if (error?.code === '23514')
      throw new BadRequestError('Check the report details.');
    if (error)
      throw new InternalServerError(
        'Could not save this request. Contact support if the problem continues.'
      );
    return NextResponse.json({ ticketId: data ?? null });
  }
);
