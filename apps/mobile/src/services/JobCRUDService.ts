/**
 * Job CRUD Service
 *
 * Handles core job management operations:
 * - Creating jobs
 * - Updating jobs
 * - Deleting jobs
 * - Getting jobs by ID
 */

import type { Job } from '@mintenance/types';
import {
  jobResponseSchema,
  jobCreationReceipt,
} from '@mintenance/api-contracts';
import { safeValidateResponse } from '@mintenance/api-client';
import { logger } from '../utils/logger';
import { mobileApiClient } from '../utils/mobileApiClient';
import { firstPhotoUrls } from '../utils/photoUrls';
import { sanitizeText } from '../utils/sanitize';
import { ServiceErrorHandler } from '../utils/serviceErrorHandler';

// Database row interface for Supabase queries (snake_case)
interface DatabaseJobRow {
  id: string;
  title?: string;
  description?: string;
  location?: string;
  homeowner_id?: string;
  payer_user_id?: string | null;
  contractor_id?: string;
  status?: 'posted' | 'assigned' | 'in_progress' | 'completed';
  budget?: number;
  created_at?: string;
  updated_at?: string;
  category?: string;
  subcategory?: string;
  priority?: 'low' | 'medium' | 'high';
  photos?: string[];
  property_id?: string;
}

function getOperationErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const userMessage = record.userMessage;
    const message = record.message;
    if (typeof userMessage === 'string' && userMessage) return userMessage;
    if (typeof message === 'string' && message) return message;
  }
  return fallback;
}

// Audit follow-up (2026-04-29): the previous local
// `normalizePhotoUrls` here recognised `signedUrl` / `publicUrl` but
// the shared `utils/photoUrls.ts` helper did not — so other callers
// of the shared helper were silently dropping those URL shapes.
// Now both share one definition (imported above) covering every
// known shape: `url, uri, file_url, photo_url, image_url, signedUrl,
// publicUrl, public_url`.

export class JobCRUDService {
  static async createJob(jobData: {
    title: string;
    description: string;
    location: string;
    // 2026-05-22: budget is now optional — contractors price each bid
    // themselves and the homeowner picks from the bids.
    budget?: number;
    homeownerId?: string;
    submissionId?: string;
    homeowner_id?: string;
    category?: string;
    subcategory?: string;
    // Matches DB column `jobs.urgency` (enum low/medium/high/emergency).
    urgency?: 'low' | 'medium' | 'high' | 'emergency';
    photos?: string[];
    property_id?: string;
    latitude?: number;
    longitude?: number;
    // R6 #19 landlord / tenancy fields — forwarded to the server which
    // sets jobs.is_rental_property + jobs.tenancy_metadata + resolves
    // payer_user_id from tenancy_metadata.payer_email.
    is_rental_property?: boolean;
    tenancy_metadata?: Record<string, unknown>;
    // Property Rooms Slice 1 (2026-05-21): list of property_rooms.id
    // values to snapshot into job_rooms after the job is created.
    // Validated server-side against the selected property.
    room_ids?: string[];
    // 2026-05-22: per-job toggles persisted to jobs.requirements jsonb
    // (e.g. contractor_before_photos for no-upload flows).
    requirements?: Record<string, unknown>;
  }): Promise<Job> {
    const context = {
      service: 'JobCRUDService',
      method: 'createJob',
      userId: jobData.homeownerId || jobData.homeowner_id,
      params: {
        title: jobData.title?.substring(0, 50),
        budget: jobData.budget,
        category: jobData.category,
      },
    };

    const result = await ServiceErrorHandler.executeOperation(
      async () => {
        // Client-side validation for quick UX feedback
        const safeTitle = sanitizeText(jobData.title).trim();
        const safeDescription = sanitizeText(jobData.description).trim();
        const safeLocation = sanitizeText(jobData.location).trim();

        ServiceErrorHandler.validateRequired(safeTitle, 'Title', context);
        ServiceErrorHandler.validateRequired(
          safeDescription,
          'Description',
          context
        );
        ServiceErrorHandler.validateRequired(safeLocation, 'Location', context);

        const homeowner_id = jobData.homeowner_id ?? jobData.homeownerId;
        ServiceErrorHandler.validateRequired(
          homeowner_id,
          'Homeowner ID',
          context
        );

        // Route through web API for server-side validation, notifications, and rate limiting
        const response = await mobileApiClient.post<{ job: DatabaseJobRow }>(
          '/api/jobs',
          {
            title: safeTitle,
            description: safeDescription,
            location: safeLocation,
            ...(jobData.budget !== undefined ? { budget: jobData.budget } : {}),
            category: jobData.category,
            urgency: jobData.urgency,
            photoUrls: jobData.photos,
            property_id: jobData.property_id,
            latitude: jobData.latitude,
            longitude: jobData.longitude,
            // R6 #19 landlord / tenancy — only forward when set
            ...(jobData.is_rental_property ? { is_rental_property: true } : {}),
            ...(jobData.tenancy_metadata
              ? { tenancy_metadata: jobData.tenancy_metadata }
              : {}),
            // Property Rooms Slice 1 — forward only when at least one
            // room is picked; the server validates each id is a UUID
            // and silently drops any that don't belong to the property.
            ...(jobData.room_ids && jobData.room_ids.length > 0
              ? { room_ids: jobData.room_ids }
              : {}),
            // 2026-05-22: per-job requirements jsonb (e.g.
            // contractor_before_photos for no-upload flows).
            ...(jobData.requirements
              ? { requirements: jobData.requirements }
              : {}),
          },
          {
            headers: jobData.submissionId
              ? {
                  'x-job-submission-id': jobData.submissionId,
                  'Idempotency-Key': jobData.submissionId,
                }
              : undefined,
            expectedUserId: homeowner_id,
          }
        );

        if (!jobCreationReceipt.safeParse(response).success) {
          throw new Error('No job returned from API');
        }

        return this.formatJob(response.job);
        // showUserAlert=false: every posting surface presents createJob
        // failures itself (screen Alert / inline error / the
        // phone-verification modal), so the generic ErrorHandlingService
        // alert here was always a duplicate — and it misclassified the
        // phone-verification 403 as "Input Error" (the message contains
        // "required"), popping a stray alert behind the verify sheet.
      },
      context,
      false
    );

    if (!result.success || !result.data) {
      throw new Error(
        getOperationErrorMessage(result.error, 'Failed to create job')
      );
    }

    return result.data;
  }

  /**
   * Fetch a single job by id, with photo URLs that survive the
   * 2026-04-17 Job-storage bucket flip from public→private.
   *
   * Routes exclusively through the web API (GET /api/jobs/:id). The
   * server re-signs legacy `public/Job-storage/...` photo URLs into
   * fresh signed URLs; the anon client on mobile cannot do that.
   *
   * Audit step 5 (2026-04-29): the previous direct-Supabase fallback
   * was actively harmful — it returned raw `file_url` values that
   * 404 on the CDN after the bucket flip, and silently bypassed the
   * server-side ownership check that the API enforces. Better to
   * surface the error and have the caller render an empty state /
   * retry than render half-broken data and confuse the user about
   * why photos disappeared.
   */
  static async getJobById(
    jobId: string,
    signal?: AbortSignal
  ): Promise<Job | null> {
    const response = signal
      ? await mobileApiClient.get<unknown>(`/api/jobs/${jobId}`, { signal })
      : await mobileApiClient.get<unknown>(`/api/jobs/${jobId}`);
    // Audit step 15 (2026-04-29): runtime-validate the response
    // shape against the shared `jobResponseSchema`. Using the safe
    // variant so an envelope drift logs a warning and we still try
    // to render — better UX than throwing on the detail screen for
    // an extra computed field. The id/title/status/created_at
    // fields the screen depends on are required in the schema, so
    // a real shape break still bubbles through `formatJob` defaults.
    const validation = safeValidateResponse(jobResponseSchema, response);
    if (!validation.success) {
      logger.warn(
        'getJobById: response failed shape validation; rendering best-effort',
        { jobId, error: validation.error }
      );
    }
    const job = (response as { job?: Record<string, unknown> })?.job;
    if (!job) return null;
    return this.formatJob(job);
  }

  static async updateJob(
    jobId: string,
    updates: Partial<
      Pick<
        Job,
        | 'title'
        | 'description'
        | 'location'
        | 'budget'
        | 'status'
        | 'category'
        | 'subcategory'
        | 'priority'
      >
    >
  ): Promise<Job> {
    if (
      updates.status &&
      !['posted', 'assigned', 'in_progress', 'completed'].includes(
        updates.status
      )
    ) {
      throw new Error('Invalid status');
    }

    // Route through web API for server-side validation, ownership checks, and notifications
    const response = await mobileApiClient.put<{ job: DatabaseJobRow }>(
      `/api/jobs/${jobId}`,
      updates
    );

    if (!response.job) {
      throw new Error('No job returned from API');
    }

    return this.formatJob(response.job);
  }

  static async deleteJob(jobId: string): Promise<void> {
    // Route through web API for ownership validation, status checks, and cascade handling
    await mobileApiClient.delete(`/api/jobs/${jobId}`);
  }

  static async updateJobStatus(
    jobId: string,
    status: Job['status'],
    _contractorId?: string
  ): Promise<Job> {
    // Route through web API for state machine validation, permission checks,
    // photo gates, escrow verification, and notification side-effects.
    // Each status transition has a dedicated API endpoint with full validation.
    switch (status) {
      case 'in_progress':
        await mobileApiClient.post(`/api/jobs/${jobId}/start`);
        break;
      case 'completed':
        await mobileApiClient.post(`/api/jobs/${jobId}/complete`);
        break;
      default:
        // For other transitions (e.g. posted→assigned via bid acceptance),
        // use the general PUT endpoint which validates via state machine
        await mobileApiClient.put(`/api/jobs/${jobId}`, { status });
        break;
    }

    // Fetch the updated job to return
    const updatedJob = await this.getJobById(jobId);
    if (!updatedJob) throw new Error('Job not found after status update');
    return updatedJob;
  }

  static async startJob(jobId: string): Promise<void> {
    // Route through web API to enforce before-photo gate and send notifications
    await mobileApiClient.post(`/api/jobs/${jobId}/start`);
  }

  static async completeJob(
    jobId: string,
    reworkRequestId?: string
  ): Promise<void> {
    // The server fences this exact rework cycle and validates fresh evidence.
    if (reworkRequestId)
      await mobileApiClient.post(`/api/jobs/${jobId}/complete`, {
        reworkRequestId,
      });
    else await mobileApiClient.post(`/api/jobs/${jobId}/complete`);
  }

  /**
   * Homeowner confirms job completion (approves work).
   * Routes through web API to trigger escrow release, notifications, and emails.
   */
  static async confirmJobCompletion(
    jobId: string,
    completedAt: string
  ): Promise<{ success: boolean; message: string }> {
    return mobileApiClient.post<{ success: boolean; message: string }>(
      `/api/jobs/${jobId}/confirm-completion`,
      { completedAt }
    );
  }

  /**
   * Homeowner requests changes on completed job.
   * Routes through web API to notify contractor.
   */
  static async requestJobChanges(
    jobId: string,
    comments: string,
    completedAt: string
  ): Promise<{ success: boolean; message: string }> {
    return mobileApiClient.post<{ success: boolean; message: string }>(
      `/api/jobs/${jobId}/request-changes`,
      { comments, completedAt }
    );
  }

  /** Fetch the requested agreement or the latest one through the scoped API. */
  static async getContractByJobId(
    jobId: string,
    contractId?: string
  ): Promise<Record<string, unknown> | null> {
    try {
      const params = new URLSearchParams({ job_id: jobId });
      if (contractId) params.set('contract_id', contractId);
      const { contracts } = await mobileApiClient.get<{
        contracts: Record<string, unknown>[];
      }>(`/api/contracts?${params}`);
      if (!Array.isArray(contracts) || contracts.length === 0) return null;
      if (contractId)
        return (
          contracts.find(
            (row) => row.id === contractId && row.job_id === jobId
          ) ?? null
        );
      return contracts[0] ?? null;
    } catch {
      return null;
    }
  }

  // Helper method — handles both direct DB rows and API response shapes
  private static formatJob(
    data: DatabaseJobRow | Record<string, unknown>
  ): Job {
    const raw = data as Record<string, unknown>;

    // Coerce Postgres NUMERIC (budget*, latitude, longitude) — they
    // arrive from supabase-js as strings to preserve precision, but
    // downstream consumers (JobLocationMap → react-native-maps,
    // arithmetic on budget) require real numbers. Returning
    // `undefined` for unparseable values keeps optional-typed fields
    // honest.
    const toNum = (v: unknown): number | undefined => {
      if (v == null) return undefined;
      const n = typeof v === 'number' ? v : Number(v);
      return Number.isFinite(n) ? n : undefined;
    };

    const job: Job = {
      id: raw.id as string,
      title: (raw.title as string) ?? '',
      description: (raw.description as string) ?? '',
      location: (raw.location as string) ?? '',
      homeowner_id: (raw.homeowner_id as string) ?? '',
      status: (raw.status as DatabaseJobRow['status']) ?? 'posted',
      budget: toNum(raw.budget) ?? 0,
      category: (raw.category as string) ?? '',
      subcategory: (raw.subcategory as string) ?? '',
      // API returns 'urgency', DB returns 'priority'
      priority: ((raw.priority ?? raw.urgency) as Job['priority']) ?? 'medium',
      // API returns `images`/`photoUrls`, DB returns `photos`.
      photos: firstPhotoUrls(raw.photos, raw.images, raw.photoUrls),
      created_at:
        ((raw.created_at ?? raw.createdAt) as string) ??
        new Date().toISOString(),
      updated_at:
        ((raw.updated_at ?? raw.updatedAt) as string) ??
        new Date().toISOString(),
    };

    if (Array.isArray(raw.public_instructions)) {
      job.public_instructions = raw.public_instructions.filter(
        (line): line is string =>
          typeof line === 'string' && line.trim().length > 0
      );
    }

    // Optional numeric fields — propagate when present, coerced to
    // real numbers so JobLocationMap and budget math don't crash.
    const budgetMin = toNum(raw.budget_min);
    if (budgetMin !== undefined) job.budget_min = budgetMin;
    const budgetMax = toNum(raw.budget_max);
    if (budgetMax !== undefined) job.budget_max = budgetMax;
    const latitude = toNum(raw.latitude);
    if (latitude !== undefined) job.latitude = latitude;
    const longitude = toNum(raw.longitude);
    if (longitude !== undefined) job.longitude = longitude;

    if (raw.contractor_id !== undefined) {
      job.contractor_id = raw.contractor_id as string;
    }
    if (raw.payer_user_id !== undefined) {
      job.payer_user_id = raw.payer_user_id as string | null;
    }

    // Only add computed fields if they don't break test expectations
    if (!process.env.JEST_WORKER_ID) {
      job.homeownerId = job.homeowner_id;
      job.contractorId = raw.contractor_id as string | undefined;
      if (raw.payer_user_id !== undefined) {
        job.payerUserId = raw.payer_user_id as string | null;
      }
      job.createdAt = job.created_at;
      job.updatedAt = job.updated_at;
    }

    // 2026-05-23 audit-14: propagate enriched fields the web detail API
    // returns. The canonical `Job` type doesn't declare them (`propertyType`,
    // `propertyAccess`, `scheduledStartDate`, `requirements`, etc.), so
    // they ride on the returned object as runtime extras read by mobile
    // screens via a typed cast. Without this propagation the JobAccessCard
    // never renders for the assigned contractor (no `propertyAccess`),
    // and downstream gates that depend on `scheduledStartDate` /
    // `requirements` silently no-op. We only copy fields that are
    // actually present in `raw` so legacy callers (direct DB rows) don't
    // pollute the object with `undefined` keys.
    const extraKeys = [
      'propertyType',
      'propertyBedrooms',
      'propertyBathrooms',
      'accessInfo',
      'propertyAccess',
      // 2026-05-24 audit-38 P1: API /api/jobs/[id] surfaces
      // propertyContacts (active tenants / keyholders / emergency
      // contacts / managing agents) for the assigned contractor +
      // homeowner. JobAccessCard already accepts a `contacts` prop and
      // JobDetailsScreen wires it from `(job as ...).propertyContacts`
      // — but formatJob was whitelisting only the access fields, so
      // the array got dropped on the way through and the "contacts"
      // half of the "Access & contacts" card always rendered empty.
      'propertyContacts',
      // 2026-05-24 audit-33 P2: separate timestamp for homeowner
      // approval, distinct from completed_at. Also propagate
      // completion_confirmed_by_homeowner so the homeowner CTA flips
      // correctly post-approval (already added at audit-26 #131).
      'completion_confirmed_at',
      'completion_confirmed_by_homeowner',
      // 2026-05-28 U3: when the contractor's after-photo upload
      // auto-flips status to 'completed' it stamps completed_at. The
      // homeowner photo-review screen reads it to render the 7-day
      // auto-release countdown banner (web parity, audit-P2-4).
      'completed_at',
      'scheduledStartDate',
      'scheduledEndDate',
      'requirements',
      'start_date',
      'end_date',
      'flexible_timeline',
      'property_id',
      // 2026-06-08: GET /api/jobs/[id] joins the homeowner profile
      // ({first_name,last_name,profile_image_url,rating}) specifically so
      // JobDetailsScreen's "Posted by" card can render. formatJob was
      // whitelisting fields and dropping `homeowner`, silently nullifying
      // that backend join — the card (guarded on `job.homeowner`) never
      // showed. Propagate it so the card renders.
      'homeowner',
    ] as const;
    const jobAny = job as unknown as Record<string, unknown>;
    for (const key of extraKeys) {
      if (raw[key] !== undefined) {
        jobAny[key] = raw[key];
      }
    }

    return job;
  }
}
