import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { BadRequestError } from '@/lib/errors/api-error';
import { requirePortfolioModeSubscription } from '@/lib/middleware/subscription-check';
import { requireOrgRole } from '@/lib/auth-manager/org-roles';

const active = ['open', 'triaged', 'in_progress', 'blocked'];
const staff = ['owner', 'manager', 'maintenance_coordinator'];

export const GET = withApiHandler(
  { roles: ['homeowner'], csrf: false, rateLimit: { maxRequests: 60 } },
  async (request, { user }) => {
    const parsed = z
      .string()
      .uuid()
      .safeParse(request.nextUrl.searchParams.get('orgId'));
    if (!parsed.success)
      throw new BadRequestError('Choose an agency workspace');
    const orgId = parsed.data;
    const blocked = await requirePortfolioModeSubscription(request, user.id, {
      orgId,
    });
    if (blocked) return blocked;
    await requireOrgRole(orgId, user.id, [
      'owner',
      'manager',
      'maintenance_coordinator',
    ]);

    const count = (
      table: 'maintenance_tickets' | 'properties' | 'organization_memberships'
    ) =>
      serverSupabase
        .from(table)
        .select('id', { head: true, count: 'exact' })
        .eq('org_id', orgId);
    const open = () => count('maintenance_tickets').in('status', active);
    const [properties, team, total, urgent, overdue, latest] =
      await Promise.all([
        count('properties'),
        count('organization_memberships')
          .eq('status', 'active')
          .in('org_role', staff),
        open(),
        open().eq('priority', 'urgent'),
        open().lt('sla_due_at', new Date().toISOString()),
        serverSupabase
          .from('maintenance_tickets')
          .select('id,title,status,priority,sla_due_at,property_id')
          .eq('org_id', orgId)
          .in('status', active)
          .order('sla_due_at', { ascending: true, nullsFirst: false })
          .order('created_at', { ascending: false })
          .limit(6),
      ]);
    for (const result of [properties, team, total, urgent, overdue, latest]) {
      if (result.error) throw result.error;
    }
    const exact = (n: number | null) => {
      if (n == null) throw new Error('Workspace count unavailable');
      return n;
    };
    return NextResponse.json(
      {
        orgId,
        properties: exact(properties.count),
        team: exact(team.count),
        open: exact(total.count),
        urgent: exact(urgent.count),
        overdue: exact(overdue.count),
        latest: latest.data ?? [],
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
);
