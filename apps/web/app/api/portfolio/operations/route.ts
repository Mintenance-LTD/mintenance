import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { BadRequestError, ForbiddenError } from '@/lib/errors/api-error';
import { requireOrgRole } from '@/lib/auth-manager/org-roles';
import { requirePortfolioModeSubscription } from '@/lib/middleware/subscription-check';

const input = z.object({
  orgId: z.string().uuid(),
  section: z.enum(['certificates', 'spending', 'contractors']),
  month: z.string().regex(/^(?:19|20)\d{2}-(0[1-9]|1[0-2])$/),
});

export const GET = withApiHandler(
  { roles: ['homeowner'], csrf: false, rateLimit: { maxRequests: 60 } },
  async (request, { user }) => {
    const parsed = input.safeParse(
      Object.fromEntries(request.nextUrl.searchParams)
    );
    if (!parsed.success)
      throw new BadRequestError('Choose an agency, report and month.');
    const { orgId, section, month } = parsed.data;
    const blocked = await requirePortfolioModeSubscription(request, user.id, {
      orgId,
    });
    if (blocked) return blocked;
    await requireOrgRole(
      orgId,
      user.id,
      section === 'certificates'
        ? ['owner', 'manager', 'maintenance_coordinator']
        : ['owner', 'manager']
    );
    const { data, error } = await serverSupabase.rpc('agency_operations', {
      p_org: orgId,
      p_actor: user.id,
      p_section: section,
      p_month: month + '-01',
    });
    if (error?.code === '42501')
      throw new ForbiddenError('Check your agency membership.');
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error('Invalid agency report');
    return NextResponse.json(
      { orgId, section, month, rows: data },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
);
