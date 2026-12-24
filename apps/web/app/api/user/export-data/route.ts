import { readExportCore, exportScope } from '@/lib/privacy/read-export-core';
import { NextResponse } from 'next/server';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { InternalServerError } from '@/lib/errors/api-error';
import {
  serverSupabase,
  createRequestScopedClient,
} from '@/lib/api/supabaseServer';

/**
 * POST /api/user/export-data
 * Download a field-limited portability snapshot for the signed-in user.
 */
export const POST = withApiHandler({}, async (request, { user }) => {
  // Use RLS-enforced client for user-scoped reads; fall back to service role
  const userDb = createRequestScopedClient(request) ?? serverSupabase;

  // Log the export request for GDPR compliance (audit log may need service role)
  await serverSupabase.from('gdpr_audit_log').insert({
    user_id: user.id,
    action: 'data_export',
    table_name: 'users',
    record_id: user.id,
    performed_by: user.id,
  });

  let snapshot;
  try {
    snapshot = await readExportCore(user.id, userDb);
  } catch {
    throw new InternalServerError(
      'A complete export is unavailable. Please retry or contact admin@mintenance.co.uk.'
    );
  }
  const exportData = {
    exported_at: new Date().toISOString(),
    scope: exportScope,
    user: snapshot.profile,
    ...snapshot.data,
  };
  return new NextResponse(JSON.stringify(exportData, null, 2), {
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="mintenance-data-export-${new Date().toISOString().split('T')[0]}.json"`,
    },
  });
});
