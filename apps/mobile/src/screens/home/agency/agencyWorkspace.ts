import type { AuthSession } from '../../../contexts/auth-types';
import { mobileApiClient } from '../../../utils/mobileApiClient';
import {
  canManageInbox,
  type PortfolioAccess,
  type Workspace,
  type WorkspaceAccess,
} from '../../properties/components/portfolioInboxModel';

export type AgencyIntent = { name: string; size: number };
export type AgencySpace = Workspace & {
  covered: boolean;
  isBillingOwner: boolean;
};
export type AgencyOverview = {
  orgId: string;
  properties: number;
  team: number;
  open: number;
  urgent: number;
  overdue: number;
  latest: {
    id: string;
    title: string;
    priority: string;
    status: string;
    sla_due_at: string | null;
    property_id: string;
  }[];
};

// These user-editable fields only prefill the setup screen. Never accept
// membership, a role, a property or an entitlement from signup metadata.
export function agencyIntent(
  session: AuthSession,
  userId: string
): AgencyIntent | null {
  const account = session.user as
    | {
        id?: string;
        user_metadata?: Record<string, unknown>;
      }
    | undefined;
  if (account?.id !== userId) return null;
  const name = account.user_metadata?.agency_name;
  const size = account.user_metadata?.agency_portfolio_size;
  if (
    typeof name !== 'string' ||
    name.trim().length < 2 ||
    name.trim().length > 100 ||
    typeof size !== 'number' ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > 9999999
  )
    return null;
  return { name: name.trim(), size };
}

type Membership = {
  id: string;
  name: string;
  organization_type: string;
  myRole: string;
  isBillingOwner?: boolean;
};

export async function readAgencyHome(wantsSetup: boolean, signal: AbortSignal) {
  const options = { signal, retries: 0 };
  const { organizations } = await mobileApiClient.get<{
    organizations: Membership[];
  }>('/api/user/organizations', options);
  const memberships = organizations.filter(
    (org) =>
      ['portfolio', 'agency', 'property_management'].includes(
        org.organization_type
      ) && canManageInbox(org.myRole)
  );
  if (!memberships.length && !wantsSetup) return null;
  const access = await mobileApiClient.get<PortfolioAccess>(
    '/api/portfolio/access',
    options
  );
  const workspace =
    access.allowed === true
      ? await mobileApiClient.get<WorkspaceAccess>(
          '/api/portfolio/workspace',
          options
        )
      : null;
  // The org list includes lapsed memberships. A positive check for another
  // organization or an individual plan cannot unlock this one.
  const spaces: AgencySpace[] = memberships.map(
    ({ id, name, myRole, isBillingOwner }) => ({
      id,
      name,
      role: myRole,
      isBillingOwner: myRole === 'owner' && isBillingOwner === true,
      covered:
        workspace?.workspaces.some(
          (space) => space.id === id && space.role === myRole
        ) === true,
    })
  );
  const canCreate =
    !spaces.length && wantsSetup && workspace?.canSetUp === true;
  return {
    spaces,
    canCreate,
    properties: canCreate ? workspace.unlinkedProperties : [],
  };
}

export async function readOverview(orgId: string, signal: AbortSignal) {
  const overview = await mobileApiClient.get<AgencyOverview>(
    '/api/portfolio/dashboard?orgId=' + encodeURIComponent(orgId),
    { signal, retries: 0 }
  );
  if (
    overview.orgId !== orgId ||
    !Array.isArray(overview.latest) ||
    ![
      overview.open,
      overview.properties,
      overview.team,
      overview.urgent,
      overview.overdue,
    ].every((count) => Number.isInteger(count) && count >= 0)
  )
    throw new Error('Invalid workspace response');
  return overview;
}
