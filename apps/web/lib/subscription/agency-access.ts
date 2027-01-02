import { z } from 'zod';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { ForbiddenError, NotFoundError } from '@/lib/errors/api-error';
import { getAgencyOwnerIds } from '@/lib/services/property-team/property-plan';

const workspaceTypes = ['agency', 'portfolio', 'property_management'];
const agencyStaffRoles = ['owner', 'manager', 'maintenance_coordinator'];
const uuid = z.string().uuid();

export function requireAgencyStaffRole(role: string) {
  if (!agencyStaffRoles.includes(role))
    throw new ForbiddenError('A workspace staff role is required');
}

export type AgencyScope = { orgId: string } | { ticketId: string };
type Workspace = {
  id: string;
  name: string;
  role: string;
  isBillingOwner: boolean;
};

// Only setup_portfolio_workspace's creator can sponsor the workspace. A
// second owner, a member's personal subscription, and a shared property
// cannot replace the original billing owner. Never cache across requests.
async function workspaceMemberships(actorId: string, orgId?: string) {
  let query = serverSupabase
    .from('organization_memberships')
    .select('org_id, org_role')
    .eq('user_id', actorId)
    .in('org_role', agencyStaffRoles)
    .eq('status', 'active');
  if (orgId) query = query.eq('org_id', orgId);
  const { data: memberships, error } = await query;
  if (error) throw error;
  const roles = new Map<string, string>(
    (memberships ?? []).map((row) => [row.org_id, row.org_role])
  );
  const covered: Workspace[] = [];
  const unavailable = new Set<string>();
  if (!roles.size) return { covered, unavailable };

  const ids = [...roles.keys()];
  const [actor, orgs, owners] = await Promise.all([
    serverSupabase
      .from('profiles')
      .select('id')
      .eq('id', actorId)
      .eq('role', 'homeowner')
      .is('deleted_at', null)
      .maybeSingle(),
    serverSupabase
      .from('organizations')
      .select('id, name, created_by')
      .in('id', ids)
      .in('organization_type', workspaceTypes)
      .order('name'),
    serverSupabase
      .from('organization_memberships')
      .select('org_id, user_id')
      .in('org_id', ids)
      .eq('org_role', 'owner')
      .eq('status', 'active'),
  ]);
  if (actor.error) throw actor.error;
  if (orgs.error) throw orgs.error;
  if (owners.error) throw owners.error;
  if (!actor.data) return { covered, unavailable };
  const activeOwners = new Set(
    (owners.data ?? []).map((row) => row.org_id + '/' + row.user_id)
  );
  const eligible = await getAgencyOwnerIds(
    (orgs.data ?? []).flatMap((org) =>
      org.created_by && activeOwners.has(org.id + '/' + org.created_by)
        ? [org.created_by]
        : []
    )
  );
  for (const org of orgs.data ?? []) {
    const role = roles.get(org.id);
    if (!role) continue;
    if (
      org.created_by &&
      activeOwners.has(org.id + '/' + org.created_by) &&
      eligible.has(org.created_by)
    ) {
      covered.push({
        id: org.id,
        name: org.name,
        role,
        isBillingOwner: role === 'owner' && org.created_by === actorId,
      });
    } else {
      unavailable.add(org.id);
    }
  }
  return { covered, unavailable };
}

export async function listAgencyWorkspaces(actorId: string) {
  return (await workspaceMemberships(actorId)).covered;
}

/** Resolve resources from database records, never a caller-supplied org hint. */
export async function hasAgencyAccess(actorId: string, scope: AgencyScope) {
  let orgId: string;
  if ('ticketId' in scope) {
    if (!uuid.safeParse(scope.ticketId).success)
      throw new NotFoundError('Ticket not found');
    const { data, error } = await serverSupabase
      .from('maintenance_tickets')
      .select('org_id')
      .eq('id', scope.ticketId)
      .maybeSingle();
    if (error) throw error;
    if (!data?.org_id) throw new NotFoundError('Ticket not found');
    orgId = data.org_id;
  } else {
    orgId = scope.orgId;
  }
  if (!uuid.safeParse(orgId).success)
    throw new NotFoundError('Workspace not found');
  const { covered, unavailable } = await workspaceMemberships(actorId, orgId);
  if (covered.some((org) => org.id === orgId)) return true;
  if (unavailable.has(orgId)) return false;
  throw new ForbiddenError('Active workspace membership required');
}

/** Generic member routes also serve contractor companies, with separate rules. */
export async function teamOrganization(orgId: string) {
  const { data, error } = await serverSupabase
    .from('organizations')
    .select('id, name, organization_type, created_by')
    .eq('id', orgId)
    .maybeSingle();
  if (error) throw error;
  if (
    !data ||
    (!workspaceTypes.includes(data.organization_type) &&
      data.organization_type !== 'contractor_company')
  ) {
    throw new NotFoundError('Organization not found');
  }
  return { ...data, agency: data.organization_type !== 'contractor_company' };
}

// Profile addresses alone are not evidence that an invitee owns the inbox.
export async function verifyAgencyInvitee(userId: string, address: string) {
  const { data, error } = await serverSupabase.auth.admin.getUserById(userId);
  if (
    error ||
    !data.user?.email_confirmed_at ||
    data.user.email?.toLowerCase() !== address.toLowerCase()
  ) {
    throw new ForbiddenError(
      'A verified email matching the invitation is required'
    );
  }
}
