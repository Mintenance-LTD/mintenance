import { NextResponse } from 'next/server';
import { withApiHandler } from '@/lib/api/with-api-handler';

// Old clients must never change shared messages or job history. A request
// for selective erasure is not an instruction to close the whole account.
export const POST = withApiHandler(
  { rateLimit: { maxRequests: 5 } },
  async () => NextResponse.json({
    code: 'ANONYMIZATION_RETIRED',
    error: 'Automatic anonymisation has been retired. No data was changed.',
    message: 'To request removal of specific information, contact admin@mintenance.co.uk. To close your account, use Delete account in Settings. Existing jobs, disputes and payments may require review.',
    privacyNotice: '/privacy',
    accountClosureEndpoint: '/api/user/delete-account',
  }, { status: 410, headers: { 'Cache-Control': 'no-store' } })
);
