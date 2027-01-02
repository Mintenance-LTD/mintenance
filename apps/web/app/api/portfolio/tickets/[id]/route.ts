import { NextResponse } from 'next/server';
import { z } from 'zod';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { requirePortfolioModeSubscription } from '@/lib/middleware/subscription-check';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '@/lib/errors/api-error';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { PropertyTeamService } from '@/lib/services/property-team/PropertyTeamService';
import { getTenantReportLink } from '@/lib/reports/agency-ticket';
import {
  isTicketStaffRole,
  listTicketStaff,
} from '@/lib/services/portfolio/ticket-staff';

const updateTicketSchema = z.object({
  status: z
    .enum(['open', 'triaged', 'in_progress', 'blocked', 'resolved', 'closed'])
    .optional(),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  expectedAssignedTo: z.string().uuid().nullable().optional(),
  resolutionNote: z.string().max(5000).optional(),
});

async function getMembershipRole(
  orgId: string,
  userId: string
): Promise<string | null> {
  const { data, error } = await serverSupabase
    .from('organization_memberships')
    .select('org_role')
    .eq('org_id', orgId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data?.org_role ?? null;
}

export const GET = withApiHandler(
  { rateLimit: { maxRequests: 30 } },
  async (request, { user, params }) => {
    const { id } = params;
    const { data: ticket, error } = await serverSupabase
      .from('maintenance_tickets')
      .select(
        'id, org_id, property_id, unit_id, title, description, category, priority, status, assigned_to, reported_by, sla_due_at, resolved_at, created_at, updated_at'
      )
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw error;
    }
    if (!ticket) {
      throw new NotFoundError('Ticket not found');
    }

    const blocked = await requirePortfolioModeSubscription(request, user.id, {
      orgId: ticket.org_id,
    });
    if (blocked) return blocked;
    const role = await getMembershipRole(ticket.org_id, user.id);
    if (
      (!role || role === 'tenant') &&
      ticket.reported_by !== user.id &&
      user.role !== 'admin'
    ) {
      throw new ForbiddenError('You do not have access to this ticket');
    }

    let updatesQuery = serverSupabase
      .from('ticket_updates')
      .select(
        'id, ticket_id, author_id, update_type, body, visibility, created_at'
      )
      .eq('ticket_id', ticket.id)
      .order('created_at', { ascending: true });

    // Reporters and tenant members must never receive staff-only notes.
    if ((!role || role === 'tenant') && user.role !== 'admin') {
      updatesQuery = updatesQuery.eq('visibility', 'tenant_visible');
    }
    const { data: updates, error: updatesError } = await updatesQuery;

    let assessmentSource: { id: string; href: string } | undefined;
    // Independently confirm access before disclosing even a source ID.
    if (role && role !== 'tenant') {
      const { data: source, error: sourceError } = await serverSupabase
        .from('portfolio_assessment_sources')
        .select('assessment_id')
        .eq('ticket_id', ticket.id)
        .maybeSingle();
      if (sourceError && !['42P01', 'PGRST205'].includes(sourceError.code))
        throw sourceError;
      if (
        source &&
        (await PropertyTeamService.getRole(user.id, ticket.property_id))
      ) {
        const { data: assessment, error: assessmentError } =
          await serverSupabase
            .from('building_assessments')
            .select('id')
            .eq('id', source.assessment_id)
            .eq('property_id', ticket.property_id)
            .eq('user_id', user.id)
            .maybeSingle();
        if (assessmentError) throw assessmentError;
        if (assessment)
          assessmentSource = {
            id: assessment.id,
            href: '/building-assessments/' + assessment.id,
          };
      }
    }

    if (updatesError) {
      throw updatesError;
    }

    const [staff, sourceReportUrl] = isTicketStaffRole(role)
      ? await Promise.all([
          listTicketStaff(ticket.org_id),
          getTenantReportLink(user.id, ticket),
        ])
      : [[], null];
    return NextResponse.json(
      {
        feature: 'portfolio_mode',
        ticket,
        staff,
        sourceReportUrl,
        updates: updates || [],
        ...(assessmentSource ? { assessmentSource } : {}),
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
);

export const PATCH = withApiHandler(
  { rateLimit: { maxRequests: 30 } },
  async (request, { user, params }) => {
    const { id } = params;
    const body = await request.json();
    const parsed = updateTicketSchema.safeParse(body);
    if (
      !parsed.success ||
      (parsed.data.expectedAssignedTo !== undefined &&
        parsed.data.assignedTo === undefined)
    ) {
      throw new BadRequestError('Invalid request body for ticket update');
    }

    const { data: existing, error: existingError } = await serverSupabase
      .from('maintenance_tickets')
      .select('id, org_id, reported_by, status, resolved_at, assigned_to')
      .eq('id', id)
      .maybeSingle();

    if (existingError) {
      throw existingError;
    }
    if (!existing) {
      throw new NotFoundError('Ticket not found');
    }

    const blocked = await requirePortfolioModeSubscription(request, user.id, {
      orgId: existing.org_id,
    });
    if (blocked) return blocked;
    const role = await getMembershipRole(existing.org_id, user.id);
    const isReporter = existing.reported_by === user.id;
    const isAdmin = user.role === 'admin';
    const canManage = isTicketStaffRole(role) || isAdmin;

    if (!canManage && !isReporter) {
      throw new ForbiddenError(
        'You do not have permission to update this ticket'
      );
    }

    if (parsed.data.status) {
      if (!canManage) {
        throw new ForbiddenError(
          'Only organization managers can change ticket status'
        );
      }
    }

    if (parsed.data.priority) {
      if (!canManage) {
        throw new ForbiddenError(
          'Only organization managers can change ticket priority'
        );
      }
    }

    if (parsed.data.assignedTo !== undefined) {
      if (!isTicketStaffRole(role)) {
        throw new ForbiddenError(
          'Only active workspace staff can assign tickets'
        );
      }
      const { assignedTo, expectedAssignedTo } = parsed.data;
      const staff = await listTicketStaff(existing.org_id);
      if (!staff.some((person) => person.id === user.id))
        throw new ForbiddenError('Active workspace membership required');
      if (assignedTo && !staff.some((person) => person.id === assignedTo))
        throw new BadRequestError(
          'Choose an active staff member of this workspace'
        );
      if (
        expectedAssignedTo !== undefined &&
        expectedAssignedTo !== existing.assigned_to
      ) {
        throw new ConflictError(
          'Assignment changed. Reload this ticket before saving.'
        );
      }
      // Older clients omit the precondition. Still close the race between
      // reading the ticket here and acquiring the row lock in the RPC.
      if (expectedAssignedTo === undefined)
        parsed.data.expectedAssignedTo = existing.assigned_to;
    }

    const { data: updated, error: updateError } = await serverSupabase.rpc(
      'update_portfolio_ticket',
      { p_ticket_id: id, p_actor_id: user.id, p_changes: parsed.data }
    );
    if (updateError?.code === '40001')
      throw new ConflictError(
        'Assignment changed. Reload this ticket before saving.'
      );
    if (updateError?.code === '42501')
      throw new ForbiddenError(
        'You no longer have permission to change this ticket.'
      );
    if (updateError?.code === '22023')
      throw new BadRequestError(
        'Check the ticket changes and choose an active workspace member.'
      );
    if (updateError?.code === 'P0002')
      throw new NotFoundError('Ticket not found');
    if (updateError) throw updateError;
    return NextResponse.json({
      feature: 'portfolio_mode',
      ticket: updated,
    });
  }
);
