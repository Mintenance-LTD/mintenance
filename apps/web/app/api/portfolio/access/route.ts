import { NextResponse } from 'next/server';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { checkPortfolioModeAccess } from '@/lib/middleware/subscription-check';
import {
  hasAgencyAccess,
  listAgencyWorkspaces,
} from '@/lib/subscription/agency-access';

/**
 * Returns whether the current user can access Portfolio Mode.
 * Intended for paywall-aware UI gating before calling protected portfolio APIs.
 */
export const GET = withApiHandler({}, async (request, { user }) => {
  const orgId = request.nextUrl.searchParams.get('orgId');
  // This is a discovery hint for the Inbox. A workspace never upgrades the
  // account and every data endpoint independently verifies the exact scope.
  const personal =
    orgId === null ? await checkPortfolioModeAccess(user.id) : null;
  const shared =
    orgId !== null
      ? await hasAgencyAccess(user.id, { orgId })
      : !personal?.allowed && (await listAgencyWorkspaces(user.id)).length > 0;
  if (shared || !personal) {
    return NextResponse.json(
      {
        feature: 'agency_workspace',
        allowed: shared,
        requiresSubscription: !shared,
        subscriptionStatus: shared ? 'workspace' : 'none',
        earlyAccessEligible: false,
        reasonCode: shared ? null : 'missing_subscription',
        message: shared
          ? null
          : 'Ask the workspace owner to check their Agency plan.',
        upgradeUrl: null,
      },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
  const access = personal;

  return NextResponse.json(
    {
      feature: 'portfolio_mode',
      allowed: access.allowed,
      requiresSubscription: access.requiresSubscription,
      subscriptionStatus: access.subscriptionStatus,
      earlyAccessEligible: access.earlyAccessEligible || false,
      reasonCode: access.reasonCode || null,
      message: access.message || null,
      upgradeUrl: '/subscription?feature=portfolio_mode',
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
});
