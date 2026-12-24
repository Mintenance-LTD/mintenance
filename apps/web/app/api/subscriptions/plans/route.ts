import { NextResponse } from 'next/server';
import { getAvailablePlans } from '@/lib/services/subscription/queries';
import { withApiHandler } from '@/lib/api/with-api-handler';

/**
 * GET /api/subscriptions/plans - public endpoint to list available plans.
 */
export const GET = withApiHandler({ auth: false }, async () => {
  const plans = await getAvailablePlans();
  if (!plans.length) {
    return NextResponse.json(
      { error: 'Subscription plans are temporarily unavailable.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  return NextResponse.json(
    { plans },
    {
      headers: {
        'Cache-Control':
          'public, max-age=3600, s-maxage=3600, stale-while-revalidate=600',
      },
    }
  );
});
