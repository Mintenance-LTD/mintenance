/**
 * POST /api/organizations/accept-invite
 *
 * R6 #18 of docs/RETENTION_ROADMAP_2026.md. Authenticated user posts the
 * invitation_token they received by email. We verify the invite row is
 * still pending and the caller's email matches, then claim the invite
 * before adding the active membership. DELETE declines a pending invite.
 *
 * GET /api/organizations/accept-invite?token=<uuid>
 *   Render-time lookup so the accept page can show "You've been invited to
 *   ORG X as Y" without yet committing.
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { requireOrgRole } from '@/lib/auth-manager/org-roles';
import {
  requireAgencyStaffRole,
  teamOrganization,
  verifyAgencyInvitee,
} from '@/lib/subscription/agency-access';
import { requirePortfolioModeSubscription } from '@/lib/middleware/subscription-check';
import { BadRequestError, ForbiddenError } from '@/lib/errors/api-error';

const postSchema = z.object({
  token: z.string().uuid(),
});

async function loadInvitation(token: string) {
  const { data, error } = await serverSupabase
    .from('organization_invitations')
    .select(
      'id, org_id, invited_email, org_role, accepted_at, revoked_at, invited_by, created_at'
    )
    .eq('invitation_token', token)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new BadRequestError('Invitation not found');
  }
  if (data.accepted_at) {
    throw new BadRequestError('Invitation already accepted');
  }
  if (data.revoked_at) {
    throw new BadRequestError('Invitation was revoked');
  }
  return data;
}

export const GET = withApiHandler(
  { rateLimit: { maxRequests: 30 } },
  async (request, { user }) => {
    const token = request.nextUrl.searchParams.get('token') || '';
    const parsed = postSchema.safeParse({ token });
    if (!parsed.success) {
      throw new BadRequestError('Invalid token');
    }
    const inv = await loadInvitation(parsed.data.token);

    const org = await teamOrganization(inv.org_id);
    if (user.email?.toLowerCase() !== inv.invited_email.toLowerCase())
      return NextResponse.json(
        { matchesYou: false },
        { headers: { 'Cache-Control': 'private, no-store' } }
      );

    return NextResponse.json(
      {
        orgId: inv.org_id,
        orgName: org?.name ?? 'Mintenance organization',
        orgType: org?.organization_type ?? null,
        role: inv.org_role,
        invitedEmail: inv.invited_email,
        matchesYou: true,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
);

export const POST = withApiHandler(
  { rateLimit: { maxRequests: 20 } },
  async (request, { user }) => {
    const body = await request.json();
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestError('token is required');
    }
    const inv = await loadInvitation(parsed.data.token);

    const { data: profile, error: profileError } = await serverSupabase
      .from('profiles')
      .select('email, role, deleted_at')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError) throw profileError;
    const profileEmail = (profile?.email as string | null) || user.email || '';
    if (
      profileEmail.toLowerCase() !== (inv.invited_email as string).toLowerCase()
    ) {
      throw new ForbiddenError(
        'This invitation was sent to a different email address'
      );
    }

    const org = await teamOrganization(inv.org_id);
    if (org.agency) {
      requireAgencyStaffRole(inv.org_role);
      if (profile?.role !== 'homeowner' || profile.deleted_at)
        throw new ForbiddenError('An active homeowner account is required');
      await verifyAgencyInvitee(user.id, inv.invited_email);
      // The recipient is not yet a member. Re-check the issuer's current
      // authority and this workspace's coverage, never the recipient's plan.
      await requireOrgRole(
        inv.org_id,
        inv.invited_by,
        inv.org_role === 'owner' ? ['owner'] : ['owner', 'manager']
      );
      const blocked = await requirePortfolioModeSubscription(
        request,
        inv.invited_by,
        { orgId: inv.org_id }
      );
      if (blocked) return blocked;
    }

    const { data: existing, error: memberError } = await serverSupabase
      .from('organization_memberships')
      .select('id, status, updated_at, org_role')
      .eq('org_id', inv.org_id as string)
      .eq('user_id', user.id)
      .maybeSingle();
    if (memberError) throw memberError;
    if (
      org.agency &&
      existing &&
      !['active', 'invited'].includes(existing.status) &&
      !(Date.parse(inv.created_at) > Date.parse(existing.updated_at))
    )
      throw new ForbiddenError('Ask a workspace manager to add you again');

    // Claim only a still-live invitation before granting access. A revoked
    // or replayed token must never reactivate a suspended teammate.
    const { data: claimed, error: markErr } = await serverSupabase
      .from('organization_invitations')
      .update({ accepted_at: new Date().toISOString(), accepted_by: user.id })
      .eq('id', inv.id)
      .eq('org_id', inv.org_id)
      .eq('invited_email', inv.invited_email)
      .eq('org_role', inv.org_role)
      .eq('invited_by', inv.invited_by)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .select('id')
      .maybeSingle();
    if (markErr) throw markErr;
    if (!claimed)
      throw new ForbiddenError('This invitation is no longer available');

    if (existing?.id) {
      if (existing.status !== 'active') {
        const { data: updated, error: upErr } = await serverSupabase
          .from('organization_memberships')
          .update({
            status: 'active',
            org_role: inv.org_role,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existing.id)
          .eq('status', existing.status)
          .eq('updated_at', existing.updated_at)
          .select('id')
          .maybeSingle();
        if (upErr) {
          throw upErr;
        }
        if (!updated)
          throw new ForbiddenError(
            'Membership changed. Request a new invitation.'
          );
      }
    } else {
      const { error: insErr } = await serverSupabase
        .from('organization_memberships')
        .insert({
          org_id: inv.org_id,
          user_id: user.id,
          org_role: inv.org_role,
          status: 'active',
        });
      if (insErr) {
        throw insErr;
      }
    }

    return NextResponse.json({
      success: true,
      orgId: inv.org_id,
      role: existing?.status === 'active' ? existing.org_role : inv.org_role,
    });
  }
);

/** The recipient may decline even after the owner's subscription ends. */
export const DELETE = withApiHandler(
  { rateLimit: { maxRequests: 20 } },
  async (request, { user }) => {
    const parsed = postSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new BadRequestError('Invalid invitation');
    const invitation = await loadInvitation(parsed.data.token);
    await verifyAgencyInvitee(user.id, invitation.invited_email);
    const { data, error } = await serverSupabase
      .from('organization_invitations')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', invitation.id)
      .eq('org_id', invitation.org_id)
      .eq('invited_email', invitation.invited_email)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data)
      throw new ForbiddenError('This invitation is no longer available');
    return NextResponse.json({ success: true });
  }
);
