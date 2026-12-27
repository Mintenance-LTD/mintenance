import { NextResponse } from 'next/server';
import { withApiHandler } from '@/lib/api/with-api-handler';

// Capability only. Do not send images or make a paid provider call to test
// availability. The analysis routes still enforce ownership and cost caps.
export const GET = withApiHandler({ auth: true }, async () =>
  NextResponse.json(
    { photoChecksEnabled: Boolean(process.env.OPENAI_API_KEY?.trim()) },
    { headers: { 'Cache-Control': 'private, no-store' } }
  )
);
