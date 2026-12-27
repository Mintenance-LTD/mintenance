import { assessmentProvider } from '@/lib/services/building-surveyor/qa-photo-gateway';
import { NextResponse } from 'next/server';
import { withApiHandler } from '@/lib/api/with-api-handler';

// Capability only. Do not send images or make a paid provider call to test
// availability. The analysis routes still enforce ownership and cost caps.
export const GET = withApiHandler({ auth: true }, async () => {
  const provider = assessmentProvider();
  return NextResponse.json(
    {
      photoChecksEnabled: provider !== 'disabled',
      walkthroughEnabled: provider === 'openai',
    },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
});
