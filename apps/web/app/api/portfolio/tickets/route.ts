import { listAgencyWorkspaces } from '@/lib/subscription/agency-access';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { requirePortfolioModeSubscription } from '@/lib/middleware/subscription-check';
import { BadRequestError, ForbiddenError } from '@/lib/errors/api-error';
import { withApiHandler } from '@/lib/api/with-api-handler';
import {
  isTicketStaffRole,
  listTicketStaff,
} from '@/lib/services/portfolio/ticket-staff';

const listQuerySchema = z.object({
  orgId: z.string().uuid().optional(),
  propertyId: z.string().uuid().optional(),
  assignee: z
    .union([z.enum(['mine', 'unassigned']), z.string().uuid()])
    .optional(),
  status: z
    .enum(['open', 'triaged', 'in_progress', 'blocked', 'resolved', 'closed'])
    .optional(),
  limit: z.coerce.number().min(1).max(100).default(25),
});

const createTicketSchema = z.object({
  orgId: z.string().uuid(),
  propertyId: z.string().uuid(),
  unitId: z.string().uuid().optional(),
  title: z.string().min(3).max(200),
  description: z.string().min(10).max(5000),
  category: z.string().max(100).default('general'),
  priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
  slaDueAt: z.string().datetime().optional(),
});

async function requireActiveMembership(
  orgId: string,
  userId: string
): Promise<string> {
  const { data, error } = await serverSupabase
    .from('organization_memberships')
    .select('id, org_role')
    .eq('org_id', orgId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle();

  if (error) {
    throw error;
  }
  if (!data) {
    throw new ForbiddenError(
      'You are not an active member of this organization'
    );
  }
  return data.org_role;
}

export const GET = withApiHandler(
  { rateLimit: { maxRequests: 30 } },
  async (request, { user }) => {
    const parsed = listQuerySchema.safeParse({
      orgId: request.nextUrl.searchParams.get('orgId') || undefined,
      propertyId: request.nextUrl.searchParams.get('propertyId') || undefined,
      assignee: request.nextUrl.searchParams.get('assignee') || undefined,
      status: request.nextUrl.searchParams.get('status') || undefined,
      limit: request.nextUrl.searchParams.get('limit') || undefined,
    });

    if (!parsed.success) {
      throw new BadRequestError('Invalid query parameters');
    }

    const resolvedOrgId =
      parsed.data.orgId ?? (await listAgencyWorkspaces(user.id))[0]?.id;
    if (!resolvedOrgId) {
      const denied = await requirePortfolioModeSubscription(request, user.id);
      if (denied) return denied;
      return NextResponse.json({
        feature: 'portfolio_mode',
        tickets: [],
        staff: [],
      });
    }
    const blocked = await requirePortfolioModeSubscription(request, user.id, {
      orgId: resolvedOrgId,
    });
    if (blocked) return blocked;

    const membershipRole = await requireActiveMembership(
      resolvedOrgId,
      user.id
    );
    const canAssign = isTicketStaffRole(membershipRole);
    const staff = canAssign ? await listTicketStaff(resolvedOrgId) : [];
    const { assignee } = parsed.data;
    if (assignee && !canAssign)
      throw new ForbiddenError(
        'Staff access is required to filter by assignee'
      );

    let query = serverSupabase
      .from('maintenance_tickets')
      .select(
        'id, org_id, property_id, unit_id, title, description, category, priority, status, assigned_to, reported_by, sla_due_at, resolved_at, created_at, updated_at'
      )
      .eq('org_id', resolvedOrgId)
      .order('created_at', { ascending: false })
      .limit(parsed.data.limit);

    if (membershipRole === 'tenant') {
      query = query.eq('reported_by', user.id);
    }

    if (parsed.data.propertyId) {
      query = query.eq('property_id', parsed.data.propertyId);
    }
    if (parsed.data.status) {
      query = query.eq('status', parsed.data.status);
    }
    if (assignee === 'unassigned') {
      query = query.is('assigned_to', null);
    } else if (assignee) {
      const target = assignee === 'mine' ? user.id : assignee;
      if (!staff.some((person) => person.id === target))
        throw new BadRequestError(
          'Choose an active staff member of this workspace'
        );
      query = query.eq('assigned_to', target);
    }

    const { data: tickets, error } = await query;
    if (error) {
      throw error;
    }

    return NextResponse.json(
      {
        feature: 'portfolio_mode',
        orgId: resolvedOrgId,
        staff,
        tickets: tickets || [],
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
);

export const POST = withApiHandler(
  { rateLimit: { maxRequests: 30 } },
  async (request, { user }) => {
    const body = await request.json();
    const parsed = createTicketSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestError('Invalid request body for ticket creation');
    }

    const blocked = await requirePortfolioModeSubscription(request, user.id, {
      orgId: parsed.data.orgId,
    });
    if (blocked) return blocked;
    await requireActiveMembership(parsed.data.orgId, user.id);

    const { data: property, error: propertyError } = await serverSupabase
      .from('properties')
      .select('id')
      .eq('id', parsed.data.propertyId)
      .eq('org_id', parsed.data.orgId)
      .maybeSingle();
    if (propertyError) throw propertyError;
    if (!property)
      throw new BadRequestError(
        'Property does not belong to this organization'
      );
    if (parsed.data.unitId) {
      const { data: unit, error: unitError } = await serverSupabase
        .from('units')
        .select('id')
        .eq('id', parsed.data.unitId)
        .eq('property_id', parsed.data.propertyId)
        .maybeSingle();
      if (unitError) throw unitError;
      if (!unit)
        throw new BadRequestError('Unit does not belong to this property');
    }

    const { data: ticket, error } = await serverSupabase
      .from('maintenance_tickets')
      .insert({
        org_id: parsed.data.orgId,
        property_id: parsed.data.propertyId,
        unit_id: parsed.data.unitId || null,
        reported_by: user.id,
        title: parsed.data.title.trim(),
        description: parsed.data.description.trim(),
        category: parsed.data.category.trim().toLowerCase(),
        priority: parsed.data.priority,
        status: 'open',
        sla_due_at: parsed.data.slaDueAt || null,
      })
      .select(
        'id, org_id, property_id, unit_id, title, description, category, priority, status, assigned_to, reported_by, sla_due_at, created_at, updated_at'
      )
      .single();

    if (error) {
      throw error;
    }

    return NextResponse.json(
      {
        feature: 'portfolio_mode',
        ticket,
      },
      { status: 201 }
    );
  }
);
