import { sanitize } from '@mintenance/security';
import { validateJobDraft, type JobCategory } from '@mintenance/api-contracts';
import { JobService } from '../../../services/JobService';
import { normalizeJobCategory, urgencyToCanonical } from './theme/templates';

/** Validate the quick-post draft before handing it to the shared job service. */

export type SubmitQuickJobResult =
  | { ok: true; jobId: string }
  | { ok: false; code: 'VALIDATION' | 'API_ERROR'; message: string };

export interface SubmitQuickJobInput {
  title: string;
  description: string;
  urgency: string;
  category: string;
  propertyId?: string;
  propertyAddress?: string;
  homeownerId: string;
  // Property Rooms Slice 1 — optional room scope, snapshotted server-side.
  roomIds?: string[];
  submissionId?: string;
}

export async function submitQuickJob(
  input: SubmitQuickJobInput
): Promise<SubmitQuickJobResult> {
  const {
    title,
    description,
    urgency,
    category,
    propertyId,
    propertyAddress,
    homeownerId,
    roomIds,
  } = input;

  // Jobs require a description. Preserve the requested window because
  // both "this week" and flexible work map to the same API priority.
  const timing =
    urgency === 'today'
      ? 'Requested for today.'
      : urgency === 'tomorrow'
        ? 'Requested for tomorrow.'
        : urgency === 'this_week'
          ? 'Requested for this week.'
          : 'The timing is flexible.';
  const fullDescription = [description.trim() || title.trim(), timing].join(
    '\n\n'
  );

  // 2026-05-01 audit P1 close-out (per-screen validateJobDraft adoption):
  // run the canonical schema before submitting so the user sees the same
  // error message the route would have rejected with.
  const draftValidation = validateJobDraft({
    title,
    description: fullDescription,
    location: propertyAddress || undefined,
    category: normalizeJobCategory(category) as JobCategory | undefined,
    urgency: urgencyToCanonical(urgency),
    propertyId,
  });
  if (!draftValidation.ok) {
    const first = draftValidation.errors[0];
    return {
      ok: false,
      code: 'VALIDATION',
      message: first?.message ?? 'Please review the form and try again.',
    };
  }

  try {
    const job = await JobService.createJob({
      submissionId: input.submissionId,
      title: sanitize.text(title, 200),
      description: sanitize.jobDescription(fullDescription),
      location: propertyAddress || '',
      homeownerId,
      category: normalizeJobCategory(category),
      urgency: urgencyToCanonical(urgency),
      property_id: propertyId,
      // 2026-05-22: quick-job-post has no photo UI. Set the silver-mode
      // opt-in so the server's photo gate accepts the post; the
      // contractor will take before-photos on arrival.
      requirements: { contractor_before_photos: true },
      ...(roomIds && roomIds.length > 0 ? { room_ids: roomIds } : {}),
    });
    return { ok: true, jobId: job.id };
  } catch (error) {
    return {
      ok: false,
      code: 'API_ERROR',
      message: error instanceof Error ? error.message : 'Failed to post job',
    };
  }
}
