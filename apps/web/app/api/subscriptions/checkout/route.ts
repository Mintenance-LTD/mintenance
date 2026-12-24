import { NextResponse } from 'next/server';
import { subscriptionReference } from '@mintenance/api-contracts';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { BadRequestError } from '@/lib/errors/api-error';
import { checkoutDetails } from '@/lib/services/subscription/checkout-details';

export const GET = withApiHandler(
  { roles: ['contractor', 'homeowner'], rateLimit: { maxRequests: 20 } },
  async (request, { user }) => {
    const ref = subscriptionReference.safeParse(
      new URL(request.url).searchParams.get('ref')
    );
    if (!ref.success) throw new BadRequestError('Invalid checkout reference');
    return NextResponse.json(await checkoutDetails(user, ref.data), {
      headers: {
        'Cache-Control': 'private, no-store',
        Vary: 'Cookie, Authorization',
      },
    });
  }
);
