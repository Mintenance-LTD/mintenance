import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { PropertyTeamService } from '@/lib/services/property-team/PropertyTeamService';
import { getEffectiveHomeownerTier } from '@/lib/subscription/early-access';
import { BadRequestError, ForbiddenError } from '@/lib/errors/api-error';
const source = z.object({
  kind: z.enum(['job', 'report', 'maintenance', 'certificate']),
  sourceId: z.string().uuid(),
});
const save = source.extend({
  revision: z.number().int().min(0),
  assignedTo: z.string().uuid().nullable(),
  dueAt: z.string().datetime().nullable(),
  waitingFor: z.enum(['manager', 'tenant', 'contractor', 'approval']),
  note: z.string().trim().max(5000),
});
const tables = {
  job: 'jobs',
  report: 'anonymous_reports',
  maintenance: 'recurring_schedules',
  certificate: 'compliance_certificates',
};
async function authorize(
  userId: string,
  propertyId: string,
  kind: keyof typeof tables,
  id: string
) {
  const access = await PropertyTeamService.authorize(
    userId,
    propertyId,
    'manage_maintenance'
  );
  if (!access.authorized)
    throw new ForbiddenError('You cannot manage this follow-up');
  const isOwner = access.role === 'owner';
  if (kind === 'report' && !isOwner) {
    const { data: assignment, error: assignmentError } = await serverSupabase
      .from('property_action_followups')
      .select('assigned_to')
      .eq('kind', 'report')
      .eq('source_id', id)
      .eq('property_id', propertyId)
      .eq('assigned_to', userId)
      .maybeSingle();
    if (assignmentError) throw assignmentError;
    if (!assignment)
      throw new ForbiddenError('You cannot manage this follow-up');
  }
  const { data, error } = await serverSupabase
    .from(tables[kind])
    .select('id')
    .eq('id', id)
    .eq('property_id', propertyId)
    .maybeSingle();
  if (error) throw error;
  if (!data)
    throw new BadRequestError('Source does not belong to this property');
  return isOwner;
}
export const GET = withApiHandler({}, async (request, { user, params }) => {
  const parsed = source.safeParse(
    Object.fromEntries(request.nextUrl.searchParams)
  );
  if (!parsed.success) throw new BadRequestError('Invalid source');
  const { kind, sourceId } = parsed.data;
  const isOwner = await authorize(user.id, params.id, kind, sourceId);
  const { data: followup, error: followupError } = await serverSupabase
    .from('property_action_followups')
    .select('*')
    .eq('kind', kind)
    .eq('source_id', sourceId)
    .maybeSingle();
  if (followupError) throw followupError;
  if (
    kind === 'report' &&
    !isOwner &&
    (followup?.assigned_to !== user.id || followup?.property_id !== params.id)
  )
    throw new ForbiddenError('You cannot manage this follow-up');
  // Source ownership can change; never disclose the former property's notes.
  if (followup && followup.property_id !== params.id)
    return NextResponse.json(
      {
        error:
          'This follow-up belongs to a previous property. Contact support before updating it.',
      },
      { status: 409, headers: { 'Cache-Control': 'private, no-store' } }
    );
  const results = await Promise.all([
    serverSupabase
      .from('property_action_updates')
      .select('id,body,created_at,delivery:notification_id(status,sent_at)')
      .eq('kind', kind)
      .eq('source_id', sourceId)
      .order('created_at', { ascending: false })
      .limit(50),
    serverSupabase
      .from('properties')
      .select('owner_id')
      .eq('id', params.id)
      .single(),
    serverSupabase
      .from('property_team_members')
      .select('user_id')
      .eq('property_id', params.id)
      .eq('status', 'accepted')
      .in('role', ['admin', 'manager']),
  ]);
  for (const result of results) if (result.error) throw result.error;
  const owner = results[1].data as { owner_id: string };
  const accepted = results[2].data as { user_id: string }[];
  const members =
    accepted.length &&
    (await getEffectiveHomeownerTier(owner.owner_id)) === 'agency'
      ? accepted
      : [];
  const { data: people, error } = await serverSupabase
    .from('profiles')
    .select('id,first_name,last_name')
    .in('id', [owner.owner_id, ...members.map((row) => row.user_id)])
    .is('deleted_at', null);
  if (error) throw error;
  return NextResponse.json(
    {
      followup,
      updates: results[0].data,
      people: people ?? [],
      hasEligibleManager: (people ?? []).some(
        (person) => person.id !== owner.owner_id
      ),
      currentUserId: user.id,
      canUnassign: kind !== 'report' || isOwner,
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
});
export const PATCH = withApiHandler({}, async (request, { user, params }) => {
  const parsed = save.safeParse(await request.json());
  if (!parsed.success) throw new BadRequestError('Invalid follow-up');
  const value = parsed.data;
  const isOwner = await authorize(
    user.id,
    params.id,
    value.kind,
    value.sourceId
  );
  if (
    isOwner &&
    value.assignedTo &&
    value.assignedTo !== user.id &&
    (await getEffectiveHomeownerTier(user.id)) !== 'agency'
  )
    throw new ForbiddenError(
      'An Agency plan is required to assign work to staff.'
    );
  const { data, error } = await serverSupabase.rpc(
    'save_property_action_followup',
    {
      p_actor: user.id,
      p_property: params.id,
      p_kind: value.kind,
      p_source: value.sourceId,
      p_revision: value.revision,
      p_assignee: value.assignedTo,
      p_due: value.dueAt,
      p_waiting: value.waitingFor,
      p_note: value.note,
    }
  );
  if (['PT409', '40001'].includes(error?.code ?? ''))
    return NextResponse.json(
      { error: 'Someone changed this follow-up. Reload before saving.' },
      { status: 409 }
    );
  if (error?.code === '42501')
    throw new ForbiddenError('You cannot manage this follow-up');
  if (error?.code === '22023')
    throw new BadRequestError(
      'Follow-up details or assignee are no longer valid. Reload before saving.'
    );
  if (error) throw error;
  return NextResponse.json({ followup: data });
});

const submitCompletion = z.object({
  reportId: z.string().uuid(),
  revision: z.number().int().min(0).max(2147483646),
  note: z.string().trim().min(1).max(5000),
});

export const POST = withApiHandler({}, async (request, { user, params }) => {
  const parsed = submitCompletion.safeParse(await request.json());
  if (!parsed.success)
    throw new BadRequestError('Enter a valid completion note.');
  const { reportId, revision, note } = parsed.data;
  // The database rechecks current membership, assignment and report state
  // while it saves. This endpoint cannot close a report or post a message.
  const { error } = await serverSupabase.rpc('submit_report_staff_completion', {
    p_actor: user.id,
    p_property: params.id,
    p_source: reportId,
    p_revision: revision,
    p_note: note,
  });
  if (['PT409', '40001'].includes(error?.code ?? ''))
    return NextResponse.json(
      {
        error:
          'This handover has changed. Refresh the case before resubmitting.',
      },
      { status: 409 }
    );
  if (error?.code === '42501')
    throw new ForbiddenError(
      'Only the assigned teammate can submit for review.'
    );
  if (error?.code === '22023')
    throw new BadRequestError(
      'This repair is no longer open for internal handover.'
    );
  if (error) throw error;
  return NextResponse.json(
    { submitted: true },
    {
      headers: { 'Cache-Control': 'private, no-store' },
    }
  );
});
