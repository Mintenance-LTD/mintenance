/** Older mobile clients still call this endpoint to check the signed-in role.
 * Subscriptions start separately through Stripe Checkout. */
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { logger } from '@mintenance/shared';

const reconcileBodySchema = z.object({
  // Older mobile clients send this hint. It cannot authorize a trial.
  role: z.enum(['homeowner', 'contractor']).optional(),
});

export const POST = withApiHandler(
  { roles: ['homeowner', 'contractor'], rateLimit: { maxRequests: 10 } },
  async (request, { user }) => {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const parsed = reconcileBodySchema.safeParse(body ?? {});
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request body', details: parsed.error.issues },
        { status: 400 }
      );
    }

    // Both session resolvers verify the current role against the profile.
    const role = user.role;
    if (parsed.data.role && parsed.data.role !== role) {
      return NextResponse.json(
        { error: 'Account role has changed. Refresh your session.' },
        { status: 409 }
      );
    }

    const actions: string[] = [];
    logger.info('Post-signup reconciliation complete', {
      service: 'auth/post-signup-reconciliation',
      userId: user.id,
      role,
      actions,
    });

    return NextResponse.json({
      success: true,
      role,
      trialInitialized: false,
      actions,
    });
  }
);
