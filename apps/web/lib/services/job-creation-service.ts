import { lookupUkPostcode } from '@/lib/services/geocoding/forward-geocode';
import { randomUUID } from 'node:crypto';
import { createJobOnce } from './jobs/create-job-once';
import { fingerprintRequest } from '@/lib/idempotency';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { validateURLs } from '@/lib/security/url-validation';
import { logger } from '@mintenance/shared';
import {
  BadRequestError,
  ForbiddenError,
  InternalServerError,
} from '@/lib/errors/api-error';
import type { JobDetail, JobSummary, User } from '@mintenance/types';
import { PropertyTeamService } from './property-team/PropertyTeamService';
import { getEffectiveHomeownerTier } from '@/lib/subscription/early-access';

interface JobCreationPayload {
  title: string;
  description?: string;
  status?: string;
  category?: string | null;
  budget?: number;
  budget_min?: number;
  budget_max?: number;
  show_budget_to_contractors?: boolean;
  require_itemized_bids?: boolean;
  location?: string | null;
  photoUrls?: string[];
  requiredSkills?: string[];
  property_id?: string;
  source_tenant_report_id?: string;
  urgency?: string;
  latitude?: number;
  longitude?: number;
  // R6 #19 landlord / tenancy fields. The payer identity is resolved
  // server-side from an authorised property relationship; clients must
  // never be able to nominate an arbitrary profile ID.
  is_rental_property?: boolean;
  // Internal-only value populated by resolvePayerFromEmail after the
  // relationship check. It must not be accepted from request payloads.
  payer_user_id?: string;
  tenancy_metadata?: Record<string, unknown>;
  // Silver-mode + future per-job flags. Persists to jobs.requirements
  // (jsonb). Live audit (2026-04-28) confirmed the column has 16 prod
  // rows already, so it's the right destination — the path was just
  // missing from the API contract.
  requirements?: Record<string, unknown>;
  // 2026-05-13 (Hire-Again loop closure): when set, the create flow
  // fires an extra "invited bid" notification to this contractor on
  // top of the standard nearby broadcast. Not persisted on the job.
  preferred_contractor_id?: string;
  /** Server-owned recurring notification scope; never assigns the job. */
  recurring_notification?: { category: string; contractorId?: string };
  // 2026-05-21 (Property Rooms Slice 1): list of property_rooms.id
  // values the job targets. Snapshotted into the job_rooms table at
  // post time. Validated against the property's actual rooms — any id
  // the property doesn't own is silently dropped (not an error: keeps
  // the create flow resilient if a room got deleted mid-post).
  room_ids?: string[];
}

type JobRow = {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  created_at: string;
  updated_at: string;
  location?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  city?: string | null;
};

const mapRowToJobDetail = (row: JobRow): JobDetail => ({
  id: row.id,
  title: row.title,
  description: row.description ?? undefined,
  status: (row.status as JobSummary['status']) ?? 'posted',
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export class JobCreationService {
  private static instance: JobCreationService;

  private constructor() {}

  static getInstance(): JobCreationService {
    if (!JobCreationService.instance) {
      JobCreationService.instance = new JobCreationService();
    }
    return JobCreationService.instance;
  }

  async createJob(
    user: Pick<User, 'id' | 'role'>,
    payload: JobCreationPayload,
    retry?: { requestId: string; fingerprint: string },
    options?: { allowPropertyDelegation: boolean }
  ): Promise<JobDetail & { dispatchStatus?: string }> {
    if (payload.source_tenant_report_id && !retry)
      throw new BadRequestError('A tenant report needs a job submission ID.');
    this.enforcePhotoRequirement(user.id, payload);
    await this.validatePhotoUrls(user.id, payload);
    const ownerId = await this.resolveJobOwner(user.id, payload.property_id);
    if (ownerId !== user.id) {
      if (!options?.allowPropertyDelegation)
        throw new ForbiddenError('Only the property owner can create this job');
      if (payload.source_tenant_report_id)
        throw new ForbiddenError(
          'Only the property owner can convert a tenant report'
        );
      if (payload.tenancy_metadata?.payer_email)
        throw new ForbiddenError(
          'Only the property owner can designate a payer'
        );
      if (
        payload.status &&
        !['draft', 'open', 'posted'].includes(payload.status)
      )
        throw new BadRequestError(
          'Shared property jobs must start as drafts or open for bids'
        );
    }
    const submission = retry ?? {
      requestId: randomUUID(),
      fingerprint: fingerprintRequest(payload),
    };
    await this.resolvePayerFromEmail(user.id, payload);
    await this.validatePreferredContractor(user.id, payload);

    const insertPayload = this.buildInsertPayload(ownerId, payload);

    // 2026-05-28 audit-90 P1: when the homeowner picked a property, the
    // property row already has city + postcode + (often) latitude +
    // longitude. The wizard was forwarding only `selectedProperty.address`
    // (the street line) as `location` — so when the server-or-client
    // geocoder ran, ambiguous street names like "65 Gloucester Road"
    // resolved to the most famous global match (London SW7) instead of
    // the homeowner's actual town. Live evidence: a Cheltenham job
    // (GL51/GL52) was geocoded to lat=51.4954,lng=-0.1826 (London) and
    // therefore never appeared on the local contractor's Find Jobs map.
    //
    // Server-side resolution order (authoritative — overrides whatever
    // the client sent):
    //   1. If property_id is set + property has its own valid
    //      latitude/longitude  → copy them onto the job (no Google call).
    //   2. If property_id is set without coords → geocode the full
    //      "address, city, postcode, country" string with UK bias.
    //   3. Else fall back to geocoding the raw location text with UK
    //      bias (defence-in-depth for property-less submissions).
    await this.resolveJobCoordinates(insertPayload);

    const result = await createJobOnce(
      user.id,
      submission.requestId,
      submission.fingerprint,
      insertPayload,
      payload.photoUrls ?? [],
      {
        tenantReportId: payload.source_tenant_report_id,
        roomIds: payload.room_ids,
        preferredContractorId: payload.preferred_contractor_id,
        recurring: payload.recurring_notification,
      }
    );
    if (result.created)
      await this.updateSeriousBuyerScore(ownerId, result.job.id, payload);

    return {
      ...mapRowToJobDetail(result.job),
      dispatchStatus: result.dispatch_status ?? undefined,
    };
  }

  /**
   * 2026-05-22: photos are required on every job (replaces the old
   * "only required if budget > £500" rule that came with the
   * homeowner-set budget field). The silver-mode/landlord-flow
   * `requirements.contractor_before_photos` opt-in lets the
   * contractor take before-photos on arrival instead, so accept
   * that as a valid substitute.
   */
  private enforcePhotoRequirement(
    userId: string,
    payload: JobCreationPayload
  ): void {
    const hasImages = payload.photoUrls && payload.photoUrls.length > 0;
    if (hasImages) return;

    const contractorBeforePhotos =
      payload.requirements &&
      typeof payload.requirements === 'object' &&
      payload.requirements.contractor_before_photos === true;
    if (contractorBeforePhotos) return;

    logger.warn('Job creation rejected: at least one photo required', {
      service: 'jobs',
      userId,
    });
    throw new BadRequestError(
      'Please add at least one photo so contractors can quote accurately'
    );
  }

  private async validatePhotoUrls(
    userId: string,
    payload: JobCreationPayload
  ): Promise<void> {
    if (!payload.photoUrls || payload.photoUrls.length === 0) {
      return;
    }

    const urlValidation = await validateURLs(payload.photoUrls, true);
    if (urlValidation.invalid.length > 0) {
      logger.warn('Invalid photo URLs rejected in job creation', {
        service: 'jobs',
        userId,
        invalidUrls: urlValidation.invalid,
      });
      throw new BadRequestError(
        `Invalid photo URLs: ${urlValidation.invalid.map((i: { error: string }) => i.error).join(', ')}`
      );
    }

    payload.photoUrls = urlValidation.valid;
  }

  /**
   * R6 #19: when the client passes tenancy_metadata.payer_email (landlord
   * flow), resolve that email to a profiles.id only when the profile is
   * already an accepted admin/manager on the selected property. A client
   * supplied payer_user_id is never trusted. Without this relationship a
   * homeowner could nominate an unrelated account as the person liable for
   * payment and expose the job in that user's payer dashboard.
   */
  private async resolvePayerFromEmail(
    userId: string,
    payload: JobCreationPayload
  ): Promise<void> {
    const clientPayerId = (
      payload as JobCreationPayload & {
        payer_user_id?: unknown;
      }
    ).payer_user_id;
    if (clientPayerId !== undefined) {
      throw new BadRequestError(
        'payer_user_id is server-managed; provide the authorised payer email instead'
      );
    }

    const meta = payload.tenancy_metadata;
    const email =
      meta && typeof meta === 'object' && typeof meta.payer_email === 'string'
        ? meta.payer_email
        : null;
    if (!email) return;

    if (!payload.property_id) {
      throw new BadRequestError(
        'A property is required when someone else is paying for the job'
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new BadRequestError('Enter a valid payer email address');
    }

    // Audit P2 (2026-04-23): the previous `.ilike('email', email...)`
    // was case-insensitive but interpreted `%`/`_` in the input as
    // LIKE wildcards. A homeowner setting `tenancy_metadata.payer_email
    // = '%@gmail.com'` could enumerate Gmail-using profiles via the
    // returned id. `.eq()` removes the wildcard interpretation
    // entirely. Live DB scan (2026-04-25) confirmed 10/10 profiles
    // have lowercase emails, so case-insensitivity is no longer
    // required — emails are normalized at insert time elsewhere.
    const { data: profile, error: profileError } = await serverSupabase
      .from('profiles')
      .select('id')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (profileError) {
      logger.error('Failed to resolve requested job payer', profileError, {
        service: 'jobs',
        userId,
        propertyId: payload.property_id,
      });
      throw new InternalServerError('Unable to validate the requested payer');
    }

    if (!profile?.id) {
      throw new BadRequestError(
        'The payer must already have an account linked to this property'
      );
    }

    if (profile.id === userId) {
      payload.payer_user_id = profile.id as string;
      return;
    }

    const { data: teamMember, error: teamError } = await serverSupabase
      .from('property_team_members')
      .select('id')
      .eq('property_id', payload.property_id)
      .eq('user_id', profile.id)
      .eq('status', 'accepted')
      .in('role', ['admin', 'manager'])
      .maybeSingle();

    if (teamError) {
      logger.error('Failed to validate job payer property access', teamError, {
        service: 'jobs',
        userId,
        propertyId: payload.property_id,
        payerProfileId: profile.id,
      });
      throw new InternalServerError('Unable to validate the requested payer');
    }

    // Only the owner can nominate a payer. An old membership must not
    // confer new billing authority after that owner's Agency access ends.
    if (!teamMember || (await getEffectiveHomeownerTier(userId)) !== 'agency') {
      throw new ForbiddenError(
        'The payer must be an accepted property admin or manager'
      );
    }

    payload.payer_user_id = profile.id as string;
  }

  private async resolveJobOwner(
    userId: string,
    propertyId?: string
  ): Promise<string> {
    if (!propertyId) return userId;

    const { data: property, error } = await serverSupabase
      .from('properties')
      .select('owner_id')
      .eq('id', propertyId)
      .maybeSingle();

    if (error) {
      throw new InternalServerError('Unable to verify property access');
    }

    if (!property?.owner_id) {
      throw new ForbiddenError('You cannot create jobs for this property');
    }
    if (property.owner_id !== userId) {
      const { authorized } = await PropertyTeamService.authorize(
        userId,
        propertyId,
        'create_job'
      );
      if (!authorized)
        throw new ForbiddenError('You cannot create jobs for this property');
    }
    return property.owner_id;
  }

  /**
   * The preferred-contractor field is a capability-bearing input: it causes
   * a direct, higher-priority notification to be sent to the selected
   * contractor.  Do not trust the client-side Hire Again deep-link to prove
   * that relationship.  Only a completed job owned by this homeowner is
   * evidence that the contractor was previously hired by them.
   */
  private async validatePreferredContractor(
    userId: string,
    payload: JobCreationPayload
  ): Promise<void> {
    if (!payload.preferred_contractor_id) return;

    const { data: priorJob, error } = await serverSupabase
      .from('jobs')
      .select('id')
      .eq('homeowner_id', userId)
      .eq('contractor_id', payload.preferred_contractor_id)
      .eq('status', 'completed')
      .limit(1)
      .maybeSingle();

    if (error) {
      logger.error(
        'Failed to validate preferred contractor relationship',
        error,
        {
          service: 'jobs',
          userId,
          preferredContractorId: payload.preferred_contractor_id,
        }
      );
      throw new InternalServerError(
        'Unable to validate the preferred contractor'
      );
    }

    if (!priorJob) {
      throw new ForbiddenError(
        'You can only select a contractor you previously hired'
      );
    }
  }

  private buildInsertPayload(
    ownerId: string,
    payload: JobCreationPayload
  ): {
    title: string;
    homeowner_id: string;
    status: string;
    description?: string;
    category?: string | null;
    urgency?: string | null;
    budget?: number;
    budget_min?: number;
    budget_max?: number;
    show_budget_to_contractors?: boolean;
    require_itemized_bids?: boolean;
    location?: string | null;
    required_skills?: string[] | null;
    property_id?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    is_rental_property?: boolean;
    payer_user_id?: string | null;
    tenancy_metadata?: Record<string, unknown>;
    requirements?: Record<string, unknown>;
  } {
    const insertPayload: {
      title: string;
      homeowner_id: string;
      status: string;
      description?: string;
      category?: string | null;
      urgency?: string | null;
      budget?: number;
      budget_min?: number;
      budget_max?: number;
      show_budget_to_contractors?: boolean;
      require_itemized_bids?: boolean;
      location?: string | null;
      required_skills?: string[] | null;
      property_id?: string | null;
      latitude?: number | null;
      longitude?: number | null;
      is_rental_property?: boolean;
      payer_user_id?: string | null;
      tenancy_metadata?: Record<string, unknown>;
      requirements?: Record<string, unknown>;
    } = {
      title: payload.title.trim(),
      homeowner_id: ownerId,
      status: payload.status ? payload.status.trim() : 'posted',
    };

    if (typeof payload.description === 'string') {
      insertPayload.description = payload.description.trim();
    }
    if (payload.category !== undefined) {
      insertPayload.category = payload.category?.trim() ?? null;
    }
    if (payload.urgency !== undefined) {
      insertPayload.urgency = payload.urgency;
    }
    if (payload.budget !== undefined) insertPayload.budget = payload.budget;
    if (payload.budget_min !== undefined)
      insertPayload.budget_min = payload.budget_min;
    if (payload.budget_max !== undefined)
      insertPayload.budget_max = payload.budget_max;
    if (payload.show_budget_to_contractors !== undefined) {
      insertPayload.show_budget_to_contractors =
        payload.show_budget_to_contractors;
    }
    if (payload.require_itemized_bids !== undefined) {
      insertPayload.require_itemized_bids = payload.require_itemized_bids;
    }
    if (payload.location !== undefined) {
      insertPayload.location = payload.location?.trim() ?? null;
    }
    if (
      payload.requiredSkills !== undefined &&
      Array.isArray(payload.requiredSkills) &&
      payload.requiredSkills.length > 0
    ) {
      insertPayload.required_skills = payload.requiredSkills;
    }
    if (payload.property_id !== undefined) {
      insertPayload.property_id = payload.property_id;
    }
    if (payload.latitude !== undefined && payload.latitude !== null) {
      insertPayload.latitude = payload.latitude;
    }
    if (payload.longitude !== undefined && payload.longitude !== null) {
      insertPayload.longitude = payload.longitude;
    }
    // R6 #19 landlord / tenancy flags.
    if (payload.is_rental_property !== undefined) {
      insertPayload.is_rental_property = payload.is_rental_property;
    }
    if (payload.payer_user_id) {
      insertPayload.payer_user_id = payload.payer_user_id;
    }
    if (
      payload.tenancy_metadata &&
      typeof payload.tenancy_metadata === 'object'
    ) {
      insertPayload.tenancy_metadata = payload.tenancy_metadata;
    }
    // Per-job requirement flags (silver-mode contractor_before_photos +
    // future per-job toggles). Persists to jobs.requirements jsonb.
    if (
      payload.requirements &&
      typeof payload.requirements === 'object' &&
      !Array.isArray(payload.requirements) &&
      Object.keys(payload.requirements).length > 0
    ) {
      insertPayload.requirements = payload.requirements;
    }

    return insertPayload;
  }

  private async updateSeriousBuyerScore(
    userId: string,
    jobId: string,
    payload: JobCreationPayload
  ): Promise<void> {
    try {
      const { SeriousBuyerService } =
        await import('@/lib/services/jobs/SeriousBuyerService');
      const photoUrls = payload.photoUrls || [];
      await SeriousBuyerService.updateScore(jobId, userId, {
        description: payload.description,
        budget: payload.budget,
        photoUrls: photoUrls.length > 0 ? photoUrls : undefined,
      });
    } catch (scoreError) {
      logger.error('Failed to calculate serious buyer score', scoreError, {
        service: 'jobs',
        jobId,
      });
    }
  }

  /**
   * 2026-05-28 audit-90 P1: resolve a job's lat/lng before insert.
   * Server is authoritative — when property_id is set we use the
   * property row's own coords (or its full address) rather than the
   * raw street-line `location` the client typed. Always overrides
   * client-supplied coordinates so a wizard that geocoded the street
   * against the wrong town can't poison the job's map position.
   */
  private async resolveJobCoordinates(insertPayload: {
    property_id?: string | null;
    location?: string | null;
    latitude?: number | null;
    longitude?: number | null;
  }): Promise<void> {
    // 1. property_id path — read the property's geo columns directly.
    if (insertPayload.property_id) {
      try {
        const { data: prop, error } = await serverSupabase
          .from('properties')
          .select('address, city, postcode, country, latitude, longitude')
          .eq('id', insertPayload.property_id)
          .maybeSingle();

        if (error) {
          logger.warn('audit-90: property lookup for geocode failed', {
            service: 'job-creation',
            propertyId: insertPayload.property_id,
            error: error.message,
          });
        } else if (prop) {
          const propertyAddress = [
            prop.address,
            prop.city,
            prop.postcode,
            prop.country,
          ]
            .filter((part) => typeof part === 'string' && part.trim())
            .join(', ');
          if (propertyAddress) insertPayload.location = propertyAddress;
          // Prefer the property's pre-computed coordinates — no API
          // call, no ambiguity, no rate limit consumed.
          const propLat =
            typeof prop.latitude === 'number'
              ? prop.latitude
              : prop.latitude != null
                ? Number(prop.latitude)
                : null;
          const propLng =
            typeof prop.longitude === 'number'
              ? prop.longitude
              : prop.longitude != null
                ? Number(prop.longitude)
                : null;
          if (
            propLat !== null &&
            propLng !== null &&
            Number.isFinite(propLat) &&
            Number.isFinite(propLng)
          ) {
            insertPayload.latitude = propLat;
            insertPayload.longitude = propLng;
            return;
          }

          // No property coords — geocode the full address line instead
          // of just the street, so ambiguous names resolve to the
          // right town. UK bias added inside geocodeAddress.
          const fullAddress = [
            prop.address,
            prop.city,
            prop.postcode,
            prop.country ?? 'UK',
          ]
            .filter((part): part is string => Boolean(part && part.trim()))
            .join(', ');

          if (fullAddress) {
            try {
              const coords = await this.geocodeAddress(fullAddress);
              if (coords) {
                insertPayload.latitude = coords.latitude;
                insertPayload.longitude = coords.longitude;
                return;
              }
            } catch (geoError) {
              logger.warn(
                'audit-90: property-address geocode failed, falling back',
                {
                  service: 'job-creation',
                  propertyId: insertPayload.property_id,
                  error:
                    geoError instanceof Error
                      ? geoError.message
                      : String(geoError),
                }
              );
            }
          }
        }
      } catch (lookupError) {
        logger.warn('audit-90: property lookup threw, continuing', {
          service: 'job-creation',
          propertyId: insertPayload.property_id,
          error:
            lookupError instanceof Error
              ? lookupError.message
              : String(lookupError),
        });
      }
    }

    // 2. Property path didn't yield coordinates — keep whatever the
    //    client sent if it's valid (no property to authoritatively
    //    override it). Otherwise geocode the raw location text.
    if (
      insertPayload.location &&
      (insertPayload.latitude == null || insertPayload.longitude == null)
    ) {
      try {
        const coords = await this.geocodeAddress(insertPayload.location);
        if (coords) {
          insertPayload.latitude = coords.latitude;
          insertPayload.longitude = coords.longitude;
        }
      } catch (geoError) {
        // Non-fatal: job is still created, just without coordinates.
        logger.warn('Failed to geocode job location', {
          service: 'job-creation',
          location: insertPayload.location,
          error:
            geoError instanceof Error ? geoError.message : String(geoError),
        });
      }
    }
  }

  /**
   * Geocode a location string to lat/lng using Google Maps API.
   * Returns null if geocoding fails or API key is not configured.
   *
   * 2026-05-28 audit-90 P1: always biased to the United Kingdom via
   * `&region=uk&components=country:GB`. Without it, ambiguous street
   * names ("Gloucester Road", "High Street") fall through to Google's
   * global-best-match and frequently land in London regardless of the
   * homeowner's actual town. The platform is UK-only — anchor to it.
   */
  private async geocodeAddress(
    address: string
  ): Promise<{ latitude: number; longitude: number } | null> {
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      const hit = await lookupUkPostcode(address);
      return hit && { latitude: hit.latitude, longitude: hit.longitude };
    }

    const encodedAddress = encodeURIComponent(address.trim());
    const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodedAddress}&region=uk&components=country:GB&key=${apiKey}`;

    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });

    const data = await response.json();

    if (data.status === 'OK' && data.results?.[0]?.geometry?.location) {
      const { lat, lng } = data.results[0].geometry.location;
      logger.info('Job location geocoded', {
        service: 'job-creation',
        address,
        lat,
        lng,
      });
      return { latitude: lat, longitude: lng };
    }

    logger.warn('Geocoding returned no results', {
      service: 'job-creation',
      address,
      status: data.status,
    });
    return null;
  }
}
