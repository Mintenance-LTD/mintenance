import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { serverSupabase } from '@/lib/api/supabaseServer';
import {
  BadRequestError,
  ForbiddenError,
  InternalServerError,
} from '@/lib/errors/api-error';
import { requirePortfolioModeSubscription } from '@/lib/middleware/subscription-check';
import { teamOrganization } from '@/lib/subscription/agency-access';
import { requireOrgRole } from '@/lib/auth-manager/org-roles';
import { getFeatureLimit } from '@/lib/feature-access-config';
import {
  readPropertyPages,
  propertyPageSize,
} from '@/lib/services/property-team/read-property-pages';
import {
  addressKey,
  FILE_LIMIT,
  IMPORT_LIMIT,
  previewProperties,
  type ImportRow,
} from '@/lib/properties/agency-import';

const field = z.string().max(501);
const schema = z
  .object({
    orgId: z
      .string()
      .uuid()
      .transform((id) => id.toLowerCase()),
    action: z.enum(['preview', 'import']),
    rows: z
      .array(
        z
          .object({
            row: z.number().int().min(2).max(1048576),
            name: field,
            address: field,
            city: field,
            postcode: field,
            type: field,
            issue: z.enum(['columns', 'formula', 'length']).optional(),
          })
          .strict()
      )
      .min(1)
      .max(IMPORT_LIMIT),
  })
  .strict();

async function input(request: Request) {
  const maxBytes = 2 * FILE_LIMIT;
  const reader = request.body?.getReader();
  if (!reader || Number(request.headers.get('content-length')) > maxBytes)
    throw new BadRequestError('Choose a smaller property file.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0,
    body = '';
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new Error();
      }
      body += decoder.decode(part.value, { stream: true });
    }
    const value = schema.parse(JSON.parse(body + decoder.decode()));
    if (new Set(value.rows.map((row) => row.row)).size !== value.rows.length)
      throw new Error();
    return value;
  } catch {
    throw new BadRequestError(
      'Check the file and submit up to ' + IMPORT_LIMIT + ' property rows.'
    );
  }
}

// Keep the app's UUIDv4 shape for the existing rooms and property APIs.
// Derive the same ID on retries and concurrent uploads of this address.
function importId(orgId: string, row: ImportRow) {
  const bytes = createHash('sha256')
    .update('property-import/v1/' + orgId + '/' + addressKey(row))
    .digest();
  bytes[6] = (bytes[6] & 15) | 0x40;
  bytes[8] = (bytes[8] & 63) | 0x80;
  const hex = bytes.toString('hex', 0, 16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-');
}

async function remainingCapacity(userId: string) {
  const limit = getFeatureLimit(
    'HOMEOWNER_PROPERTY_LIMIT',
    'homeowner',
    'agency'
  );
  if (limit === 'unlimited') return Infinity;
  if (typeof limit !== 'number' || !Number.isSafeInteger(limit))
    throw new ForbiddenError('Agency property access required.');
  const { count, error } = await serverSupabase
    .from('properties')
    .select('id', { head: true, count: 'exact' })
    .eq('owner_id', userId);
  if (error || count == null || !Number.isSafeInteger(count))
    throw new InternalServerError('Could not verify property capacity.');
  return Math.max(0, limit - count);
}

async function writeRows(rows: ImportRow[], ownerId: string, orgId: string) {
  const pending = rows.filter((row) => row.status === 'ready');
  // One transaction per batch. Attach the destination on INSERT, never
  // create a personal property and try to link it in a second request.
  for (let start = 0; start < pending.length; start += 50) {
    const batch = pending.slice(start, start + 50);
    const fields = batch.map((row) => ({
      id: importId(orgId, row),
      owner_id: ownerId,
      org_id: orgId,
      property_name: row.name,
      address: row.address,
      city: row.city,
      postcode: row.postcode,
      property_type: row.type,
      country: 'United Kingdom',
      is_primary: false,
    }));
    let reason = 'Could not confirm this batch. Retry to check it safely.';
    try {
      // The enforce_property_plan trigger checks quota and the active
      // billing owner on each insert. DO NOTHING cannot edit a saved row.
      const { data, error } = await serverSupabase
        .from('properties')
        .upsert(fields, { onConflict: 'id', ignoreDuplicates: true })
        .select('id');
      if (!error && data) {
        const created = new Set(data.map((item) => item.id));
        batch.forEach((row, i) => {
          const inserted = created.has(fields[i].id);
          row.status = inserted ? 'imported' : 'duplicate';
          row.message = inserted
            ? 'Imported'
            : 'Previously imported. No changes made.';
        });
        continue;
      }
      if (error?.code === 'PPL01')
        reason = 'Property limit reached. Check the plan before retrying.';
      if (error?.code === '42501')
        reason = 'Workspace access changed. Check the Agency plan.';
    } catch {
      // A transport failure can occur after COMMIT. Never assume success.
    }
    for (const row of pending.slice(start)) {
      row.status = 'failed';
      row.message = reason;
    }
    break;
  }
}

export const POST = withApiHandler(
  { roles: ['homeowner'], rateLimit: { maxRequests: 15 } },
  async (request, { user }) => {
    const { orgId, action, rows } = await input(request);
    const blocked = await requirePortfolioModeSubscription(request, user.id, {
      orgId,
    });
    if (blocked) return blocked;
    await requireOrgRole(orgId, user.id, ['owner']);
    const org = await teamOrganization(orgId);
    if (!org.agency || org.created_by !== user.id)
      throw new ForbiddenError(
        'Only the Agency billing owner can import properties.'
      );
    const [existing, capacity] = await Promise.all([
      readPropertyPages<{
        id: string;
        address: string;
        city: string | null;
        postcode: string | null;
      }>((after) => {
        const query = serverSupabase
          .from('properties')
          .select('id,address,city,postcode')
          .eq('org_id', orgId)
          .order('id')
          .limit(propertyPageSize);
        return after === null ? query : query.gt('id', after);
      }),
      remainingCapacity(user.id),
    ]);
    const results = previewProperties(rows, existing, capacity);
    if (action === 'import') await writeRows(results, user.id, orgId);
    return NextResponse.json(
      { orgId, workspace: org.name, rows: results },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
);
