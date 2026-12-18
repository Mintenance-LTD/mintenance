import { NextResponse } from 'next/server';
import {
  serverSupabase,
  createRequestScopedClient,
} from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { readPropertyEntrySecret } from '@/lib/services/property-entry-secret';
import {
  NotFoundError,
  ForbiddenError,
  BadRequestError,
} from '@/lib/errors/api-error';
import { validateRequest } from '@/lib/validation/validator';
import { updatePropertySchema } from '@/lib/validation/schemas';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { PropertyTeamService } from '@/lib/services/property-team/PropertyTeamService';
import { resolveAddressCoordinates } from '@/lib/services/geocoding/forward-geocode';
import { normalisePropertyType } from '@/lib/properties/property-type';
import { saveProperty } from '@/lib/properties/save-property';
import { resignJobStorageUrls } from '@/lib/api/job-storage';

export const GET = withApiHandler(
  { rateLimit: { maxRequests: 30 } },
  async (request, { user, params }) => {
    // 2026-05-23 audit-15 P1: previously this route ran the
    // PropertyTeamService.authorize() gate and THEN read through
    // `createRequestScopedClient` (RLS-bound to the caller). Live
    // properties RLS only grants SELECT to owner / admin / org_member —
    // property_team_members are not on the policy. Accepted team
    // members would pass the in-code authorize() check then get
    // `data: null` from the RLS read and see a confusing 404. The
    // authorize() call IS the security boundary here (the same
    // pattern audit-12 #62 adopted for the access PATCH and audit-14
    // #78 adopted for the contractor property-access read), so using
    // serverSupabase after a verified authorize() is consistent.

    // Allow property owner OR team members with any role to view
    const { authorized, role: propertyRole } =
      await PropertyTeamService.authorize(user.id, params.id, 'view');

    if (!authorized && user.role !== 'admin') {
      throw new NotFoundError('Property not found');
    }

    const { data, error } = await serverSupabase
      .from('properties')
      .select('*')
      .eq('id', params.id)
      .maybeSingle();

    if (error || !data) {
      throw new NotFoundError('Property not found');
    }

    // Property uploads are stored in Job-storage and may contain either a
    // legacy public URL or an earlier signed URL. Refresh those URLs at read
    // time so property history does not break when a signed URL expires or
    // when the bucket is private. External/CDN URLs pass through unchanged.
    const storedPhotos = Array.isArray((data as { photos?: unknown }).photos)
      ? ((data as { photos: unknown[] }).photos.filter(
          (photo): photo is string => typeof photo === 'string'
        ) as string[])
      : [];
    const freshPhotos = await resignJobStorageUrls(storedPhotos, user.id);
    const propertyData: Record<string, unknown> = {
      ...(data as Record<string, unknown>),
      photos: freshPhotos,
    };

    // 2026-05-24 audit-37 P0: previously returned select('*') to any
    // role that satisfied 'view' — including the viewer team role.
    // That meant a viewer-role teammate could read key_safe_code
    // immediately from this surface, bypassing the careful
    // contractor-side 1-hour reveal window in
    // lib/services/jobs/key-safe-reveal.ts and any future
    // homeowner-defined ACL. Now: only the property owner and the
    // platform admin get the code through this surface. Managers
    // (who can edit the property + compliance) get the rest of the
    // access fields but not the code itself; contractors with an
    // assigned job continue to use the gated /api/jobs/[id] path
    // which applies the 1h reveal rule. Viewer gets nothing extra
    // either — they were the most acute case named by the audit.
    const isOwnerOrPlatformAdmin =
      propertyRole === 'owner' || user.role === 'admin';
    propertyData.key_safe_code = isOwnerOrPlatformAdmin
      ? await readPropertyEntrySecret(params.id, user.id)
      : null;
    if (!isOwnerOrPlatformAdmin) {
      const redacted = propertyData;
      // Always strip the code for non-owner/non-platform-admin
      // callers. Other access fields (access_mode, access_notes,
      // stopcock_location, etc.) are kept because managers need them
      // to plan visits — only the unlock code itself is the
      // physical-entry secret.
      redacted.key_safe_code = null;
    }

    // 2026-05-26 audit-57 P2: surface the caller's role on the
    // payload so mobile/web can hide owner-only / admin-only actions
    // (Delete, Manage Team, etc.) from viewer/manager team members.
    // The server still enforces every gate independently — this is a
    // UX hint, not the security boundary.
    const propertyWithRole = {
      ...propertyData,
      _role: user.role === 'admin' ? 'platform_admin' : propertyRole,
    };

    return NextResponse.json(propertyWithRole);
  }
);

export const PUT = withApiHandler(
  { rateLimit: { maxRequests: 30 } },
  async (request, { user, params }) => {
    // 2026-05-23 audit-15 P1: same fix as GET above — managers (a
    // property_team_members role) pass the in-code edit() gate but
    // RLS UPDATE on properties only grants owner. The userDb update
    // returned `data: null` for every manager edit and the route 404'd
    // even though the authorize check succeeded. Service-role write
    // after a verified authorize() restores parity between the security
    // check and the storage layer.

    // Require manager+ role for edits
    const { authorized } = await PropertyTeamService.authorize(
      user.id,
      params.id,
      'edit'
    );
    if (!authorized && user.role !== 'admin') {
      throw new ForbiddenError(
        'You do not have permission to edit this property'
      );
    }

    // Validate and sanitize input using Zod schema
    const validation = await validateRequest(request, updatePropertySchema);
    if ('headers' in validation) {
      return validation;
    }

    const {
      name,
      address,
      city,
      postcode,
      country,
      type,
      bedrooms,
      bathrooms,
      squareFeet,
      yearBuilt,
      photos,
      latitude,
      longitude,
    } = validation.data;

    // Build the update payload conditionally so we don't overwrite
    // existing values with `undefined` when the client only sends a
    // subset. Previously every field was unconditionally set, which
    // also meant lat/long were never persisted on edit because
    // `undefined` shadowed any prior value (and the schema didn't
    // accept them anyway — fixed in step 13).
    const updateData: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (name !== undefined) updateData.property_name = name;
    if (address !== undefined) updateData.address = address;
    if (city !== undefined) updateData.city = city;
    if (postcode !== undefined) updateData.postcode = postcode;
    if (country !== undefined) updateData.country = country;
    // 2026-07-27 bug fix: same failure mode as the square_footage note below.
    // updatePropertySchema accepts house / flat / apartment / … because that is
    // what the forms offer, but properties_property_type_check permits only
    // residential | commercial | rental. This wrote the client's word straight
    // through, so saving an edit from mobile — which posts the literal 'house'
    // — hit 23514 and surfaced as "Database operation failed" with nothing
    // saved. POST has always normalised; PUT never did.
    if (type !== undefined) {
      const canonicalType = normalisePropertyType(type);
      if (!canonicalType) {
        throw new BadRequestError(`Unsupported property type: ${type}`);
      }
      updateData.property_type = canonicalType;
    }
    if (bedrooms !== undefined) updateData.bedrooms = bedrooms ?? null;
    if (bathrooms !== undefined) updateData.bathrooms = bathrooms ?? null;
    // 2026-05-21 bug fix: the DB CHECK constraint
    // `properties_square_footage_check` rejects `square_footage = 0`
    // (must be > 0 OR null), and `properties_year_built_check`
    // requires year >= 1800. The form initialises both fields with
    // `parseInt(value) || 0`, so a user who clears the input sends
    // `0` → DB returns 23514 → "Database operation failed" 500.
    // Coerce 0 → null here so the value parks as "unknown" instead.
    if (squareFeet !== undefined) {
      updateData.square_footage =
        squareFeet === null || squareFeet === 0 ? null : squareFeet;
    }
    if (yearBuilt !== undefined) {
      updateData.year_built =
        yearBuilt === null || yearBuilt === 0 ? null : yearBuilt;
    }
    if (photos !== undefined) updateData.photos = photos || [];


    // 2026-05-28 audit-91 P1: server-authoritative geocode on update.
    // Only re-resolve when an address-affecting field actually changed
    // (or when the client explicitly sent lat/lng) so unrelated field
    // edits don't burn a Google API call on every PUT.
    const addressFieldChanged =
      address !== undefined ||
      city !== undefined ||
      postcode !== undefined ||
      country !== undefined ||
      latitude !== undefined ||
      longitude !== undefined;
    if (addressFieldChanged) {
      // Read current values so the geocoder sees the merged address,
      // not just the deltas in this PUT.
      const { data: existing, error: lookupError } = await serverSupabase
        .from('properties')
        .select('address, city, postcode, country, latitude, longitude')
        .eq('id', params.id)
        .maybeSingle();
      if (lookupError || !existing) throw new BadRequestError('Unable to verify the current property location.');
      const merged = {
        address: (address ?? existing?.address) as string | null | undefined,
        city: (city ?? existing?.city) as string | null | undefined,
        postcode: (postcode ?? existing?.postcode) as string | null | undefined,
        country: (country ?? existing?.country) as string | null | undefined,
        clientLatitude: typeof latitude === 'number' ? latitude : null,
        clientLongitude: typeof longitude === 'number' ? longitude : null,
      };
      // An edit form sends the full address even for a name-only change.
      // Keep a saved pin unless the address changes or a new pin is supplied.
      const sameAddress = (['address','city','postcode','country'] as const).every(
        key => (merged[key] ?? '').trim().toLowerCase() === (existing[key] ?? '').trim().toLowerCase()
      );
      if (!sameAddress || latitude !== undefined || longitude !== undefined ||
          existing.latitude == null || existing.longitude == null) {
        const resolved = await resolveAddressCoordinates(merged);
        if (resolved || !sameAddress) {
          updateData.latitude = resolved?.latitude ?? null;
          updateData.longitude = resolved?.longitude ?? null;
        }
      }
    }

    const data = await saveProperty(user.id, params.id, updateData);
    data.key_safe_code = data.owner_id === user.id || user.role === 'admin'
      ? await readPropertyEntrySecret(params.id, user.id)
      : null;

    // Editing a property does not grant access to its physical-entry secret.
    // Match the GET response policy for managers and property administrators.
    if (data.owner_id !== user.id && user.role !== 'admin') {
      data.key_safe_code = null;
    }

    return NextResponse.json({ success: true, data });
  }
);

export const DELETE = withApiHandler(
  { rateLimit: { maxRequests: 30 } },
  async (_request, { user, params }) => {
    // Only property owner can delete
    const { authorized } = await PropertyTeamService.authorize(
      user.id,
      params.id,
      'delete'
    );
    if (!authorized && user.role !== 'admin') {
      throw new ForbiddenError(
        'Only the property owner can delete this property'
      );
    }

    // 2026-05-24 audit-34 P1: refuse to delete a property that's
    // attached to an assigned or in-progress job. jobs.property_id is
    // ON DELETE SET NULL live (verified via pg_constraint), so a
    // delete here silently severs the link mid-job — the contractor
    // loses access instructions, the homeowner loses room scope, and
    // any /api/jobs/[id] enrichment that joins on property_id starts
    // returning null. Block on the same set of in-flight job states
    // the account-delete route blocks on.
    const { count: activeJobCount, error: activeJobErr } = await serverSupabase
      .from('jobs')
      .select('id', { count: 'exact', head: true })
      .eq('property_id', params.id)
      .in('status', ['assigned', 'in_progress']);

    if (activeJobErr) {
      logger.error('Failed to check active jobs before property delete', {
        service: 'properties',
        propertyId: params.id,
        error: activeJobErr.message,
      });
      throw activeJobErr;
    }

    // 2026-05-26 audit-65 P1: also check for cross-flow blockers
    // that the deletion would silently break / orphan:
    //   - anonymous_reports survive a property delete and stay
    //     READABLE as of 2026-07-26 (migration 20260726115252 made
    //     anonymous_report_tokens.property_id ON DELETE SET NULL, so
    //     the token row — which is what the owner-scoped RLS and the
    //     `anonymous_report_tokens!inner` joins resolve through —
    //     outlives the property instead of cascading). Retention no
    //     longer depends on this blocker. It is kept because the
    //     report's property linkage still nulls out, so a landlord
    //     with several properties could no longer tell which one a
    //     retained report referred to. Blocking prompts them to
    //     resolve first, preserving that context.
    //   - maintenance_tickets.property_id is CASCADE — portfolio
    //     users would silently lose ticket history. Block on
    //     non-terminal tickets (anything not closed/resolved).
    const [anonReportsRes, maintenanceTicketsRes] = await Promise.all([
      serverSupabase
        .from('anonymous_reports')
        .select('id', { count: 'exact', head: true })
        .eq('property_id', params.id),
      // Use service-role: maintenance_tickets RLS is org-scoped and
      // a homeowner deleting their property may not be on the org
      // (e.g. portfolio user with multiple orgs). The blocker check
      // is the security boundary here, not the read.
      //
      // audit-76 follow-up Suggestion #5: also count NULL-status
      // tickets as "open" — `.not('status', 'in', (...))` returns
      // NULL on NULL inputs (3-valued logic), so rows with no status
      // were silently slipping past the blocker and getting wiped by
      // the cascade. `.or('status.is.null,...)` catches both.
      serverSupabase
        .from('maintenance_tickets')
        .select('id', { count: 'exact', head: true })
        .eq('property_id', params.id)
        .or('status.is.null,status.not.in.("closed","resolved","cancelled")'),
    ]);

    const blockers: Array<{ code: string; count: number; message: string }> =
      [];
    if ((activeJobCount ?? 0) > 0) {
      blockers.push({
        code: 'ACTIVE_JOBS_ON_PROPERTY',
        count: activeJobCount ?? 0,
        message: `${activeJobCount} job(s) attached to this property are still assigned or in progress. Complete, cancel, or detach them before deleting the property.`,
      });
    }
    if (!anonReportsRes.error && (anonReportsRes.count ?? 0) > 0) {
      blockers.push({
        code: 'ANONYMOUS_REPORTS_ON_PROPERTY',
        count: anonReportsRes.count ?? 0,
        message: `${anonReportsRes.count} anonymous report(s) reference this property. The reports themselves are retained if you delete it, but they would lose their link to this property. Resolve or archive them first so the history stays attributable.`,
      });
    }
    if (
      !maintenanceTicketsRes.error &&
      (maintenanceTicketsRes.count ?? 0) > 0
    ) {
      blockers.push({
        code: 'OPEN_MAINTENANCE_TICKETS_ON_PROPERTY',
        count: maintenanceTicketsRes.count ?? 0,
        message: `${maintenanceTicketsRes.count} open maintenance ticket(s) are attached to this property. Resolve or close them before deleting (closed tickets cascade with the property by design).`,
      });
    }

    if (blockers.length > 0) {
      logger.warn('Property delete blocked', {
        service: 'properties',
        propertyId: params.id,
        userId: user.id,
        blockerCodes: blockers.map((b) => b.code),
      });
      return NextResponse.json(
        {
          error: 'Property delete blocked by active marketplace state.',
          blockers,
        },
        { status: 409 }
      );
    }

    // 2026-05-24 audit-34 P2: admin previously bypassed the authorize
    // gate but the DELETE ran through a request-scoped client (RLS-
    // bound). Live properties RLS only grants DELETE where
    // auth.uid() = owner_id — admin has SELECT only — so an admin
    // delete returned success:true while the row survived. Use the
    // service-role client when the caller is admin, and the RLS
    // client when the caller is the owner. Either path verifies the
    // affected row count to catch the silent-no-op case.
    const dbClient =
      user.role === 'admin'
        ? serverSupabase
        : (createRequestScopedClient(_request) ?? serverSupabase);

    const { data: deleted, error } = await dbClient
      .from('properties')
      .delete()
      .eq('id', params.id)
      .select('id');

    if (error) {
      logger.error('Error deleting property', error, {
        service: 'properties',
        propertyId: params.id,
        userId: user.id,
      });
      throw error;
    }

    if (!deleted || deleted.length === 0) {
      // RLS swallowed the delete (or the row was already gone). Fail
      // loud rather than report success.
      logger.warn('Property delete returned no rows', {
        service: 'properties',
        propertyId: params.id,
        userId: user.id,
        role: user.role,
      });
      throw new BadRequestError(
        'Property could not be deleted — it may already be gone or you may ' +
          'not have permission. Contact support if this persists.'
      );
    }

    return NextResponse.json({ success: true });
  }
);
