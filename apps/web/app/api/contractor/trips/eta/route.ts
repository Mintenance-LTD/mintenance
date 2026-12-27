import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { validateRequest } from '@/lib/validation/validator';
import { scheduleTravelAlert } from '@/lib/services/notifications/TravelAlert';
import { NotificationProcessorService } from '@/lib/services/notifications/NotificationProcessorService';

const input = z.object({ jobId: z.string().uuid() }).strict();

// A GPS write is only a wake-up signal. The recipient, active trip, ETA
// and sharing state must all come from the server.
export const POST = withApiHandler(
  { roles: ['contractor'], rateLimit: { maxRequests: 12 } },
  async (request, { user }) => {
    const parsed = await validateRequest(request, input);
    if (parsed instanceof NextResponse) return parsed;
    const id = await scheduleTravelAlert(user.id, parsed.data.jobId);
    if (id)
      await NotificationProcessorService.processQueuedNotifications({ id });
    return NextResponse.json(
      { ok: true },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }
);
