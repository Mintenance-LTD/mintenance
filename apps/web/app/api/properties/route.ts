import {
  primaryAndNewestFirst,
  propertyPageSize,
  readPropertyPages,
} from '@/lib/services/property-team/read-property-pages';
import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import {
  serverSupabase,
  createRequestScopedClient,
} from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { ConflictError, InternalServerError } from '@/lib/errors/api-error';
import { getAgencyOwnerIds } from '@/lib/services/property-team/property-plan';
import { rateLimiter } from '@/lib/rate-limiter';
import { sanitizeText } from '@/lib/sanitizer';
import { validateRequest } from '@/lib/validation/validator';
import { createPropertySchema } from '@/lib/validation/schemas';
import { getFeatureLimit } from '@/lib/feature-access-config';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { getEffectiveHomeownerTier } from '@/lib/subscription/early-access';
import { resolveAddressCoordinates } from '@/lib/services/geocoding/forward-geocode';
import { normalisePropertyType } from '@/lib/properties/property-type';
import { saveProperty } from '@/lib/properties/save-property';
import { resignJobStorageUrls } from '@/lib/api/job-storage';

// Type definition for property insert data
interface PropertyInsertData {
  property_name: string;
  address: string;
  property_type: string;
  is_primary: boolean;
  photos?: string[];
  city?: string;
  postcode?: string;
  country?: string;
  bedrooms?: number;
  bathrooms?: number;
  square_footage?: number;
  // R6 step 13 (2026-04-29): mobile sends device GPS or Mapbox
  // geocoding result; persisted so map / nearby-contractor /
  // geo-pricing features have coords on first load.
  latitude?: number;
  longitude?: number;
}

/**
 * Get all properties for the current user
 * GET /api/properties
 * Rate limit is per-user so one user cannot exhaust the bucket for others (e.g. same IP/localhost).
 */
export const GET = withApiHandler(
  { rateLimit: false },
  async (request, { user }) => {
    // Use RLS-enforced client for user-scoped reads; fall back to service role
    const userDb = createRequestScopedClient(request) ?? serverSupabase;

    // Per-user rate limit: 60 GETs per minute per user (avoids 429 on quick-create when session + properties load)
    const rateLimitResult = await rateLimiter.checkRateLimit({
      identifier: `properties:get:${user.id}`,
      windowMs: 60000,
      maxRequests: 60,
    });

    if (!rateLimitResult.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again in a moment.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(rateLimitResult.retryAfter || 60),
            'X-RateLimit-Limit': String(60),
            'X-RateLimit-Remaining': String(rateLimitResult.remaining),
            'X-RateLimit-Reset': new Date(
              rateLimitResult.resetTime
            ).toISOString(),
          },
        }
      );
    }

    // 2026-05-26 audit-57 P2: support an opt-in `includeShared`
    // query param so callers like QuickJobModal can also include
    // properties the user is a non-owner team member on. Default
    // behaviour (no param) is unchanged: owner-only, RLS-scoped.
    // `includeShared=create_job` returns owned + memberships that
    // confer create_job (owner/admin/manager roles per
    // PropertyTeamService.PERMISSION_MATRIX). Each row carries a
    // `_role` hint so the UI knows whether it owns the property.
    const url = new URL(request.url);
    const includeShared = url.searchParams.get('includeShared');

    const PROPERTY_COLS =
      'id, property_name, address, property_type, is_primary, photos, city, postcode, country, bedrooms, bathrooms, latitude, longitude, created_at, updated_at';

    const ownProperties = await readPropertyPages((after) => {
      const query = userDb
        .from('properties')
        .select(PROPERTY_COLS)
        .eq('owner_id', user.id)
        .order('id')
        .limit(propertyPageSize);
      return after === null ? query : query.gt('id', after);
    });

    type PropertyRow = Record<string, unknown> & { id: string };
    const ownTagged: PropertyRow[] = ownProperties
      .sort(primaryAndNewestFirst)
      .map((property) => ({ ...property, _role: 'owner' as const }));

    let result = ownTagged;

    if (includeShared) {
      // Service-role embed: require an accepted role AND the owner's
      // current Agency entitlement before returning data or signing photos.
      const ROLES_WITH_CREATE_JOB =
        includeShared === 'create_job'
          ? ['admin', 'manager'] // owner already covered by the own-properties block
          : ['admin', 'manager', 'viewer'];
      const memberships = await readPropertyPages((after) => {
        const query = serverSupabase
          .from('property_team_members')
          .select(
            `id, role, property_id, properties:property_id (owner_id, ${PROPERTY_COLS})`
          )
          .eq('user_id', user.id)
          .eq('status', 'accepted')
          .in('role', ROLES_WITH_CREATE_JOB)
          .order('id')
          .limit(propertyPageSize);
        return after === null ? query : query.gt('id', after);
      });
      {
        // supabase-js types the embedded `properties:property_id (...)`
        // relation as an array even though it's a many-to-one FK; each
        // membership row carries at most one property. Defensively
        // flatMap + filter so we don't crash on stale joins.
        type MemberRow = {
          role: 'admin' | 'manager' | 'viewer';
          property_id: string;
          properties: PropertyRow[] | PropertyRow | null;
        };
        const shared = (memberships as unknown as MemberRow[]).flatMap((m) => {
          const props = Array.isArray(m.properties)
            ? m.properties
            : m.properties
              ? [m.properties]
              : [];
          return props.flatMap(({ owner_id, ...p }) =>
            p.id === m.property_id && typeof owner_id === 'string'
              ? [{ ownerId: owner_id, property: { ...p, _role: m.role } }]
              : []
          );
        });
        const agencyOwners = await getAgencyOwnerIds(
          shared.map((row) => row.ownerId)
        );
        // De-duplicate against own list (a user could in theory own
        // and have a stale membership row for the same property).
        const ownIds = new Set(ownTagged.map((p) => p.id));
        result = [
          ...ownTagged,
          ...shared.flatMap(({ ownerId, property }) =>
            agencyOwners.has(ownerId) && !ownIds.has(property.id)
              ? [property]
              : []
          ),
        ];
      }
    }

    // Refresh persisted Job-storage URLs for both owned and shared property
    // rows. The upload endpoint returns signed URLs for compatibility, but
    // those URLs eventually expire; the stored object path is re-signed only
    // for this authorized response. External/CDN URLs pass through unchanged.
    const propertiesWithFreshPhotos = [];
    for (let start = 0; start < result.length; start += 50) {
      propertiesWithFreshPhotos.push(
        ...(await Promise.all(
          result.slice(start, start + 50).map(async (property) => {
            const storedPhotos = Array.isArray(property.photos)
              ? property.photos.filter(
                  (photo): photo is string => typeof photo === 'string'
                )
              : [];
            return {
              ...property,
              photos: await resignJobStorageUrls(storedPhotos, user.id),
            };
          })
        ))
      );
    }

    return NextResponse.json({
      properties: propertiesWithFreshPhotos,
    });
  }
);

/**
 * Create a new property
 * POST /api/properties
 */
export const POST = withApiHandler(
  { roles: ['homeowner', 'admin'], rateLimit: { maxRequests: 30 } },
  async (request, { user }) => {
    // Use RLS-enforced client for user-scoped operations; fall back to service role
    const userDb = createRequestScopedClient(request) ?? serverSupabase;

    // Enforce property count limit based on subscription tier
    if (user.role === 'homeowner') {
      // Check early access first, then subscription
      const tier = await getEffectiveHomeownerTier(user.id);
      const limit = getFeatureLimit(
        'HOMEOWNER_PROPERTY_LIMIT',
        'homeowner',
        tier
      );

      if (limit !== 'unlimited') {
        if (
          typeof limit !== 'number' ||
          !Number.isSafeInteger(limit) ||
          limit < 1
        )
          throw new InternalServerError(
            'Unable to verify your property limit. Please retry.'
          );
        const { count, error } = await userDb
          .from('properties')
          .select('id', { count: 'exact', head: true })
          .eq('owner_id', user.id);

        if (error || count == null || !Number.isSafeInteger(count) || count < 0)
          throw new InternalServerError(
            'Unable to verify your property count. Please retry.'
          );
        const currentCount = count;
        if (currentCount >= limit) {
          return NextResponse.json(
            {
              error: `Property limit reached. Your ${tier === 'free' ? 'Free' : tier} plan allows ${limit} ${limit === 1 ? 'property' : 'properties'}.`,
              limit,
              current: currentCount,
              upgradeUrl: '/pricing',
            },
            { status: 403 }
          );
        }
      }
    }

    // Validate and sanitize input using Zod schema
    const validation = await validateRequest(request, createPropertySchema);
    if ('headers' in validation) {
      return validation;
    }

    const body = validation.data;

    // Compose address from mobile's split fields or use web's single address
    const address =
      body.address ||
      [
        body.address_line1,
        body.address_line2,
        body.city,
        body.county,
        body.postcode,
        body.country,
      ]
        .filter(Boolean)
        .join(', ');

    // Normalise the client's vocabulary onto the three values the CHECK
    // accepts. Shared with PUT via lib/properties/property-type — this logic
    // used to live only here, and PUT writing the raw value through was what
    // made editing a property from mobile fail against the constraint.
    const property_type =
      normalisePropertyType(body.property_type as string | null | undefined) ??
      body.property_type;

    // Auto-generate property_name if not provided (mobile doesn't send it)
    const property_name =
      body.property_name || body.address_line1 || address.split(',')[0];

    const is_primary = body.is_primary ?? false;

    // Create the property with sanitized data
    const insertData: PropertyInsertData = {
      property_name: sanitizeText(property_name, 255),
      address: sanitizeText(address, 500),
      property_type,
      is_primary,
    };

    // Store city/postcode/country if provided (from mobile's split
    // fields). `country` was previously dropped on insert despite
    // being in the schema and the DB column existing — now persisted.
    if (body.city) insertData.city = sanitizeText(body.city, 100);
    if (body.postcode) insertData.postcode = sanitizeText(body.postcode, 20);
    if (body.country) insertData.country = sanitizeText(body.country, 50);
    if (body.bedrooms !== undefined) insertData.bedrooms = body.bedrooms;
    if (body.bathrooms !== undefined) insertData.bathrooms = body.bathrooms;
    if (body.square_footage !== undefined)
      insertData.square_footage = body.square_footage;

    // 2026-05-28 audit-91 P1: server-authoritative geocode.
    //
    // Mobile AddPropertyScreen uses expo-location Location.geocodeAsync
    // which has no UK region/country bias — it only respects device
    // locale. An iOS device set to en-US could resolve a Cheltenham
    // GL51 8NE address to a London or US match. Web's job-creation
    // path already audits its way around this (audit-90), but property
    // creation was still trusting client coords blindly.
    //
    // Resolver rules:
    //   1. If client sent lat/lng inside the UK bounding box, trust
    //      them (preserves manually-dropped map pins).
    //   2. Otherwise re-geocode the full "address, city, postcode,
    //      country" string with Google's UK bias.
    // Always non-fatal — if Google has no key or no result, we just
    // persist null coords (same as before this fix).
    const resolved = await resolveAddressCoordinates({
      address: insertData.address,
      city: insertData.city,
      postcode: insertData.postcode,
      country: insertData.country,
      clientLatitude: typeof body.latitude === 'number' ? body.latitude : null,
      clientLongitude:
        typeof body.longitude === 'number' ? body.longitude : null,
    });
    if (resolved) {
      insertData.latitude = resolved.latitude;
      insertData.longitude = resolved.longitude;
    }

    // Add photos if provided
    if (body.photos && body.photos.length > 0) {
      insertData.photos = body.photos;
    }

    let property;
    try {
      property = await saveProperty(
        user.id,
        crypto.randomUUID(),
        { ...insertData },
        true
      );
    } catch (error) {
      if (
        typeof error === 'object' &&
        error &&
        'code' in error &&
        error.code === 'PPL01'
      )
        return NextResponse.json(
          {
            error: 'Property limit reached. Check your current plan.',
            upgradeUrl: '/pricing',
          },
          { status: 403 }
        );
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23505'
      ) {
        throw new ConflictError('A property with this name already exists');
      }
      throw error;
    }

    logger.info('Property created successfully', {
      propertyId: property.id,
      userId: user.id,
      service: 'properties',
    });

    // Invalidate cached properties list so the new row appears immediately on redirect.
    // Without this, apps/web/app/properties/page.tsx serves stale cached data for up to 5 minutes.
    try {
      revalidatePath('/properties');
    } catch (err) {
      logger.warn('Failed to revalidate /properties path', {
        service: 'properties',
        err: String(err),
      });
    }

    return NextResponse.json({
      success: true,
      property,
    });
  }
);
