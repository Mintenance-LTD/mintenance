import { publicJobInstructions } from '@/lib/contractor/bid-details';
import { NextRequest, NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { readPropertyEntrySecret } from '@/lib/services/property-entry-secret';
import { ForbiddenError, NotFoundError } from '@/lib/errors/api-error';
import { resignJobStorageUrls } from '@/lib/api/job-storage';
import { canRevealKeySafeCode } from '@/lib/services/jobs/key-safe-reveal';
import {
  isMarketplaceContractor,
  marketplaceArea,
  marketplaceCoordinate,
} from '@/lib/services/jobs/marketplace-privacy';
import { PropertyTeamService } from '@/lib/services/property-team/PropertyTeamService';

export async function handleGet(
  request: NextRequest,
  {
    user,
    params,
  }: {
    user: { id: string; [k: string]: unknown };
    params: Record<string, string>;
  }
): Promise<NextResponse> {
  // The explicit participant gate below applies equally to cookie and bearer
  // sessions. Legacy jobs SELECT policies omit designated payers. Do not return
  // data or fetch related resources until that gate succeeds.
  const userDb = serverSupabase;

  const { id } = params;

  // Explicit column selection to avoid leaking sensitive data.
  // Audit step 4 finish (2026-04-29): selecting `urgency` (the
  // canonical DB column per migration 002_job_system) instead of
  // the previous `priority`. The PUT/PATCH handler now writes to
  // `urgency` too — keeping the GET on the wrong column meant
  // edited urgencies appeared as 'medium' in detail view even
  // though the save succeeded.
  const { data, error } = await userDb
    .from('jobs')
    .select(
      // 2026-05-24 audit-26 P2: include `completion_confirmed_by_homeowner`
      // so the mobile homeowner CTA can pick the right post-completion
      // state. Without it the field returned undefined and the JobsQuickActions
      // / JobDetailsCTA gates that check "Review Work" vs "Leave a Review"
      // both fell through silently — a homeowner who'd already approved the
      // work saw "Review Work" again, and the auto-release timer-aware copy
      // never appeared.
      'id, title, description, status, homeowner_id, payer_user_id, contractor_id, category, budget, budget_min, budget_max, show_budget_to_contractors, urgency, archived_at, location, city, postcode, latitude, longitude, start_date, end_date, scheduled_start_date, scheduled_end_date, flexible_timeline, access_info, requirements, property_id, completed_at, completion_confirmed_at, completion_confirmed_by_homeowner, created_at, updated_at'
    )
    .eq('id', id)
    .single();

  if (error) {
    if (error.code === 'PGRST116') {
      logger.warn('Job not found', {
        service: 'jobs',
        userId: user.id,
        jobId: id,
      });
      throw new NotFoundError('Job not found');
    }
    logger.error('Failed to load job', error, {
      service: 'jobs',
      userId: user.id,
      jobId: id,
    });
    throw error;
  }

  const row = data as Record<string, unknown>;
  // Determine private access before loading any contacts or lifecycle data.
  const isHomeowner = row.homeowner_id === user.id;
  const isDesignatedPayer = row.payer_user_id === user.id;
  const isAssignedContractor = row.contractor_id === user.id;
  const isPropertyManager =
    user.role === 'homeowner' &&
    !isHomeowner &&
    !isDesignatedPayer &&
    typeof row.property_id === 'string' &&
    (
      await PropertyTeamService.authorize(
        user.id,
        row.property_id,
        'create_job'
      )
    ).authorized;
  const hasPrivateAccess =
    isHomeowner ||
    isDesignatedPayer ||
    isAssignedContractor ||
    isPropertyManager ||
    user.role === 'admin';
  if (
    !hasPrivateAccess &&
    user.role === 'contractor' &&
    !row.archived_at &&
    (row.status === 'posted' || row.status === 'open') &&
    !row.contractor_id &&
    (await isMarketplaceContractor(user.id))
  ) {
    const { data: attachments } = await userDb
      .from('job_attachments')
      .select('file_url')
      .eq('job_id', id)
      .eq('file_type', 'image');
    const photos = await resignJobStorageUrls(
      (attachments ?? []).map((item) => item.file_url),
      user.id
    );
    const area = marketplaceArea(row.postcode);
    const showBudget = row.show_budget_to_contractors !== false;
    return NextResponse.json({
      job: {
        id: row.id,
        title: row.title,
        description: row.description ?? '',
        category: row.category,
        status: row.status,
        urgency: row.urgency,
        budget: showBudget ? Number(row.budget ?? 0) : 0,
        budget_min: showBudget ? row.budget_min : null,
        budget_max: showBudget ? row.budget_max : null,
        public_instructions: publicJobInstructions(row.requirements),
        location: area,
        postcode: area,
        latitude: marketplaceCoordinate(row.latitude),
        longitude: marketplaceCoordinate(row.longitude),
        images: photos,
        photos,
        homeowner_id: row.homeowner_id,
        contractor_id: null,
        created_at: row.created_at,
        updated_at: row.updated_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    });
  }
  if (!hasPrivateAccess) {
    logger.warn('Unauthorized job access attempt', {
      service: 'jobs',
      userId: user.id,
      role: user.role,
      jobId: id,
      jobStatus: row.status,
      homeownerId: row.homeowner_id,
      payerUserId: row.payer_user_id,
      contractorId: row.contractor_id,
    });
    throw new ForbiddenError('You do not have permission to view this job');
  }

  logger.info('Job retrieved', {
    service: 'jobs',
    userId: user.id,
    jobId: id,
  });

  // Fetch + re-sign photo URLs server-side. Mobile homeowner job detail
  // hero was rendering empty because:
  //   1. This handler previously returned `images: []` (never queried photos).
  //   2. Mobile's fallback `JobCRUDService.getJobById` queried Supabase
  //      directly, which returns raw legacy `public/Job-storage/...` URLs
  //      that 404 after the 2026-04-17 bucket flip.
  // Sign URLs here so the canonical /api/jobs/[id] caller (mobile detail
  // screen) gets working URLs for free, matching the /api/jobs list
  // endpoint behaviour shipped in commit e3d85cef.
  const [attachmentsRes, photoMetaRes] = await Promise.all([
    userDb
      .from('job_attachments')
      .select('file_url')
      .eq('job_id', id)
      .eq('file_type', 'image'),
    userDb
      .from('job_photos_metadata')
      .select('id, photo_url, photo_type, created_at')
      .eq('job_id', id)
      .order('created_at', { ascending: true }),
  ]);
  const rawPhotos = [
    ...(attachmentsRes.data ?? []).map((a: { file_url: string }) => a.file_url),
    ...(photoMetaRes.data ?? []).map((p: { photo_url: string }) => p.photo_url),
  ];
  const signedPhotos = await resignJobStorageUrls(rawPhotos, user.id);
  // Preserve photo identity/type while returning fresh, viewer-authorized URLs.
  const lifecyclePhotos = (photoMetaRes.data ?? []).map((photo, index) => ({
    ...photo,
    photo_url: signedPhotos[(attachmentsRes.data ?? []).length + index],
  }));

  // Coerce Postgres NUMERIC columns (serialised as strings by
  // supabase-js to preserve precision) into real JS numbers. The
  // mobile JobLocationMap passes `latitude` / `longitude` straight
  // into `react-native-maps` <MapView initialRegion> + <Marker
  // coordinate> props which crash the native Android module on a
  // string. Budgets need to be real numbers so any consumer doing
  // arithmetic (avg, sum, comparison) doesn't NaN-out via string
  // concatenation. Returning `null` for invalid values keeps
  // downstream `typeof === 'number'` guards honest.
  const toNum = (v: unknown): number | null => {
    if (v == null) return null;
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? n : null;
  };

  // No `property_type` column on `jobs`. The previous hardcoded
  // `propertyType: 'house'` was lying to every detail-screen viewer;
  // if a job has a `property_id`, the real property_type lives on
  // the linked properties row. Query best-effort + don't break the
  // detail page if the join fails.
  let propertyType: string | null = null;
  let propertyBedrooms: number | null = null;
  let propertyBathrooms: number | null = null;
  // 2026-05-23 audit: extended to also include the access columns so
  // mobile contractors get the same data the web contractor page sees.
  // Previously only `access_info` (the free-text field on `jobs`) was
  // surfaced; the structured property access fields (key_safe_code,
  // access_notes, stopcock/gas/consumer locations, access_mode) lived
  // only on the linked `properties` row and never reached mobile.
  // key_safe_code is gated by canRevealKeySafeCode() — same 1h-before-
  // start window the web contractor page uses (key-safe-reveal.ts).
  let propertyAccess: {
    access_mode: string | null;
    key_safe_code: string | null;
    access_notes: string | null;
    stopcock_location: string | null;
    gas_isolator_location: string | null;
    consumer_unit_location: string | null;
  } | null = null;
  // 2026-05-24 audit-30 P1: surface property_contacts to the assigned
  // contractor + homeowner. The card on mobile is literally titled
  // "Access & contacts" but rendered access fields only — a contractor
  // could be en route or on-site without ever seeing the tenant,
  // keyholder, managing-agent, or emergency contact the landlord
  // attached to the property. The CHECK constraint on contact_role
  // allows {tenant, keyholder, emergency_contact, managing_agent};
  // we filter to `is_active = true` so the contractor never gets a
  // stale phone number for someone who's no longer involved.
  let propertyContacts: {
    id: string;
    name: string;
    contact_role: string;
    phone: string | null;
    email: string | null;
    unit_label: string | null;
    notes: string | null;
  }[] = [];
  if (row.property_id) {
    // 2026-05-23 audit-14: properties RLS only grants SELECT to owner /
    // admin / org_member — the assigned contractor isn't on the policy.
    // Reading via `userDb` returned `null` for every contractor caller
    // and `propertyAccess` was silently undefined on mobile JobAccessCard.
    // The user identity + role check above (homeowner / admin / assigned
    // contractor / contractor-viewing-open-job) is the authoritative
    // gate, and the `showFullAccess` branch below re-filters to homeowner
    // /admin/assigned-contractor before exposing access fields. Using
    // serverSupabase here is the same pattern audit-12 #62 adopted for
    // the property access PATCH (managers also aren't on the policy).
    const { data: propertyRow } = await serverSupabase
      .from('properties')
      .select(
        'property_type, bedrooms, bathrooms, access_mode, key_safe_code, access_notes, stopcock_location, gas_isolator_location, consumer_unit_location'
      )
      .eq('id', row.property_id as string)
      .maybeSingle();
    if (propertyRow) {
      const p = propertyRow as Record<string, unknown>;
      propertyType = (p.property_type as string | null) ?? null;
      propertyBedrooms = (p.bedrooms as number | null) ?? null;
      propertyBathrooms = (p.bathrooms as number | null) ?? null;

      // Reveal logic — homeowners always see everything; the assigned
      // contractor sees structured fields but the key_safe_code is
      // gated by the 1h-before-scheduled-start window.
      const isAssignedContractor =
        user.id === (row.contractor_id as string | null);
      const showFullAccess =
        isHomeowner || user.role === 'admin' || isAssignedContractor;

      if (showFullAccess) {
        const canSeeCode =
          isHomeowner ||
          user.role === 'admin' ||
          canRevealKeySafeCode({
            status: row.status as string | null,
            scheduled_start_date: row.scheduled_start_date as
              | string
              | null
              | undefined,
          });
        propertyAccess = {
          access_mode: (p.access_mode as string | null) ?? null,
          key_safe_code: canSeeCode
            ? await readPropertyEntrySecret(
                row.property_id as string,
                user.id,
                row.id as string
              )
            : null,
          access_notes: (p.access_notes as string | null) ?? null,
          stopcock_location: (p.stopcock_location as string | null) ?? null,
          gas_isolator_location:
            (p.gas_isolator_location as string | null) ?? null,
          consumer_unit_location:
            (p.consumer_unit_location as string | null) ?? null,
        };

        // Fetch active property_contacts. property_contacts RLS only
        // grants SELECT to the owner/admin (verified live via pg_policy
        // 2026-05-24); the assigned contractor is not on the policy,
        // so use serverSupabase scoped by property_id. The
        // showFullAccess gate above already filters to the people who
        // are allowed to see contact info.
        const { data: contactRows } = await serverSupabase
          .from('property_contacts')
          .select('id, name, contact_role, phone, email, unit_label, notes')
          .eq('property_id', row.property_id as string)
          .eq('is_active', true)
          .order('contact_role', { ascending: true })
          .order('name', { ascending: true });
        if (contactRows) {
          propertyContacts = contactRows as typeof propertyContacts;
        }
      }
    }
  }

  // 2026-06-06 audit: the mobile JobDetails "Posted by" card reads
  // job.homeowner.{first_name,last_name,profile_image_url,rating} but this
  // handler only ever returned `homeowner_id`, so the card silently never
  // rendered ({job.homeowner && ...} guard fell through). Fetch the poster's
  // public-facing profile fields. The properties RLS pattern above shows the
  // assigned contractor isn't always on the SELECT policy, so use
  // serverSupabase; we expose name + avatar + rating only, never contact data.
  let homeowner: {
    first_name: string | null;
    last_name: string | null;
    profile_image_url: string | null;
    rating: number | null;
    jobs_count: number | null;
  } | null = null;
  if (row.homeowner_id) {
    // 2026-06-08 audit: run the profile read + the poster's job count in
    // parallel. The count feeds the "N jobs posted" subtitle on the mobile
    // "Posted by" card (JobDetailsScreen). Job.homeowner.jobs_count is
    // already declared in @mintenance/types but was never populated, so
    // the subtitle stayed blank — add a cheap head/count query here.
    const [hoRes, jobsCountRes] = await Promise.all([
      serverSupabase
        .from('profiles')
        .select('first_name, last_name, profile_image_url, avatar_url, rating')
        .eq('id', row.homeowner_id as string)
        .maybeSingle(),
      serverSupabase
        .from('jobs')
        .select('id', { count: 'exact', head: true })
        .eq('homeowner_id', row.homeowner_id as string),
    ]);
    const hoRow = hoRes.data;
    if (hoRow) {
      const h = hoRow as Record<string, unknown>;
      homeowner = {
        first_name: (h.first_name as string | null) ?? null,
        last_name: (h.last_name as string | null) ?? null,
        profile_image_url:
          (h.profile_image_url as string | null) ??
          (h.avatar_url as string | null) ??
          null,
        rating: toNum(h.rating),
        jobs_count: jobsCountRes.count ?? null,
      };
    }
  }

  const budget = toNum(row.budget);
  const budgetMin = toNum(row.budget_min);
  const budgetMax = toNum(row.budget_max);

  // Format comprehensive job data for frontend
  const formattedJob = {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    status: row.status,
    urgency: row.urgency ?? 'medium',
    budget: budget ?? 0,
    budget_min: budgetMin ?? budget ?? 0,
    budget_max: budgetMax ?? budget ?? 0,
    start_date: row.start_date,
    end_date: row.end_date,
    flexible_timeline: row.flexible_timeline || false,
    location: row.location || '',
    city: row.city || '',
    postcode: row.postcode || '',
    propertyType,
    propertyBedrooms,
    propertyBathrooms,
    accessInfo: row.access_info || '',
    // Structured property access fields. Null when the job has no
    // property_id, when the caller isn't homeowner/admin/assigned-
    // contractor, or when the lookup fails. key_safe_code is null
    // unless the caller is the homeowner / admin OR the assigned
    // contractor inside the 1h pre-visit reveal window.
    propertyAccess,
    // 2026-05-24 audit-30 P1: active property contacts (tenant,
    // keyholder, emergency_contact, managing_agent) the landlord has
    // attached to this property. Empty array when the caller isn't
    // entitled to access info or there are no contacts.
    propertyContacts,
    scheduledStartDate: row.scheduled_start_date,
    scheduledEndDate: row.scheduled_end_date,
    images: signedPhotos,
    photos: signedPhotos,
    lifecyclePhotos,
    completed_at: row.completed_at ?? null,
    completion_confirmed_at: row.completion_confirmed_at ?? null,
    public_instructions: publicJobInstructions(row.requirements),
    requirements: row.requirements ?? null,
    latitude: toNum(row.latitude),
    longitude: toNum(row.longitude),
    homeowner_id: row.homeowner_id,
    payer_user_id: row.payer_user_id,
    contractor_id: row.contractor_id,
    // 2026-06-06 audit: poster profile for the mobile "Posted by" HostCard.
    homeowner,
    // 2026-05-24 audit-26 P2: pass through the completion flag so mobile
    // can drive the homeowner post-completion CTA (Review Work vs Leave
    // a Review) without round-tripping a separate query.
    completion_confirmed_by_homeowner:
      row.completion_confirmed_by_homeowner ?? false,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  } as Record<string, unknown>;

  return NextResponse.json({ job: formattedJob });
}
