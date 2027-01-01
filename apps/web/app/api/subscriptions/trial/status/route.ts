import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { BadRequestError } from '@/lib/errors/api-error';
import { verifyTrialSession } from '@/lib/services/subscription/trial-fulfillment';

const schema = z
  .object({
    sessionId: z
      .string()
      .max(255)
      .regex(/^cs_(?:test|live)_[A-Za-z0-9_]+$/),
  })
  .strict();
export const POST = withApiHandler(
  { roles: ['homeowner', 'contractor'], rateLimit: { maxRequests: 20 } },
  async (request, { user }) => {
    const params = schema.safeParse(await request.json().catch(() => null));
    if (!params.success)
      throw new BadRequestError('Invalid checkout reference');
    return NextResponse.json(
      await verifyTrialSession(params.data.sessionId, user),
      {
        headers: {
          'Cache-Control': 'private, no-store',
          Vary: 'Cookie, Authorization',
        },
      }
    );
  }
);
