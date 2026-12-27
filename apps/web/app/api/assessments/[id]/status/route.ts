import { assessmentProvider } from '@/lib/services/building-surveyor/qa-photo-gateway';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger, isAssessmentUnassessable } from '@mintenance/shared';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '@/lib/errors/api-error';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { resignAssessmentUrls } from '@/lib/api/assessment-storage';
import { getAssessmentResult } from '@/lib/services/building-surveyor/assessment-result';
import { getRecaptureMessage } from '@/lib/services/building-surveyor/recapture-guidance';

/**
 * GET /api/assessments/:id/status
 *
 * Poll assessment processing status. Returns the assessment record
 * including validation_status ('pending' | 'processing' | 'completed' | 'failed')
 * and assessment_data (AI analysis results when complete).
 *
 * Mobile client: VideoProcessingStatusScreen polls this every 2s.
 */
export const GET = withApiHandler(
  { rateLimit: { maxRequests: 60 } },
  async (_request, { user, params }) => {
    const assessmentId = params.id as string;

    const { data, error } = await serverSupabase
      .from('building_assessments')
      .select(
        'id, user_id, job_id, property_id, domain, damage_type, severity, confidence, ' +
          'safety_score, compliance_score, insurance_risk_score, urgency, ' +
          'assessment_data, validation_status, video_url, created_at, updated_at'
      )
      .eq('id', assessmentId)
      .single();

    if (error || !data) {
      throw new NotFoundError('Assessment not found');
    }

    const assessment = data as unknown as Record<string, unknown>;

    // Only allow owner or admin to view
    if (assessment.user_id !== user.id && user.role !== 'admin') {
      throw new NotFoundError('Assessment not found');
    }

    // Fetch associated images
    const { data: images } = await serverSupabase
      .from('assessment_images')
      .select('id, image_url, image_index')
      .eq('assessment_id', assessmentId)
      .order('image_index', { ascending: true });

    // Sign each stored image separately so unavailable photos retain their index.
    const imageRows = images || [];
    const signedImages = await Promise.all(imageRows.map(async (img) => {
      const [url] = await resignAssessmentUrls([img.image_url], 3600, assessmentId, assessment.user_id as string, {
        jobId: assessment.job_id as string | null,
        viewerId: user.id, admin: user.role === 'admin',
      });
      return { ...img, image_url: url ?? null };
    }));
    const status = assessment.validation_status as string;
    const requiresRecapture = isAssessmentUnassessable(
      assessment.assessment_data
    );
    const result = getAssessmentResult(assessment.assessment_data);
    const observationOnly = result?.protocol === 'observation-only-v1';
    const hasResult = status !== 'processing' && result !== null;
    const isComplete = hasResult;
    const isFailed = [
      'failed',
      'ai_analysis_failed',
      'ai_analysis_skipped_no_auth',
    ].includes(status);

    // Completion means a stored AI result; human approval is exposed separately.
    const analysis = (
      assessment.assessment_data as Record<string, unknown> | null
    )?.analysis as { startedAt?: string } | undefined;
    const leaseExpired =
      Date.now() -
        Date.parse(analysis?.startedAt ?? String(assessment.updated_at)) >=
      6 * 60 * 1000;
    return NextResponse.json({
      id: assessment.id,
      status,
      isComplete,
      isFailed,
      isValidated: !requiresRecapture && status === 'validated',
      requiresRecapture,
      message: requiresRecapture
        ? getRecaptureMessage(assessment.assessment_data)
        : undefined,
      photoChecksEnabled: assessmentProvider() !== 'disabled',
      canRetry:
        !requiresRecapture &&
        !hasResult &&
        imageRows.length > 0 &&
        (status !== 'processing' || leaseExpired),
      processingStatus: requiresRecapture
        ? 'insufficient_evidence'
        : isFailed
          ? 'failed'
          : isComplete
            ? 'ready'
            : status === 'processing'
              ? 'processing'
              : 'pending',
      assessment: hasResult
        ? {
            domain: assessment.domain,
            damageType: observationOnly ? null : assessment.damage_type,
            severity: observationOnly ? null : assessment.severity,
            confidence: observationOnly ? null : assessment.confidence,
            safetyScore: observationOnly ? null : assessment.safety_score,
            complianceScore: observationOnly
              ? null
              : assessment.compliance_score,
            insuranceRiskScore: observationOnly
              ? null
              : assessment.insurance_risk_score,
            urgency: observationOnly ? null : assessment.urgency,
            data: result,
          }
        : null,
      videoUrl: assessment.video_url,
      images: signedImages,
      createdAt: assessment.created_at,
      updatedAt: assessment.updated_at,
    });
  }
);

/**
 * PATCH /api/assessments/:id/status
 *
 * 2026-04-30 audit P0-1 follow-up: replaces the direct
 * `supabase.from('building_assessments').update(...)` calls that lived
 * in the mobile `triggerAIAnalysis.ts` flow. The Mint AI background
 * trigger persists analysis output back to the assessment row through
 * this endpoint so RLS + ownership checks live in one place.
 *
 * Owner-only — admins must use `/api/admin/building-assessments`.
 */
const patchSchema = z
  .object({
    validation_status: z
      .enum([
        'pending',
        'processing',
        'needs_review',
        'completed',
        'validated',
        'failed',
        'ai_analysis_failed',
        'ai_analysis_skipped_no_auth',
      ])
      .optional(),
    damage_type: z.string().max(120).optional(),
    damage_type_canonical: z.string().max(120).optional(),
    severity: z.string().max(60).optional(),
    confidence: z.number().min(0).max(100).optional(),
    urgency: z
      .enum(['monitor', 'needs_attention', 'urgent', 'emergency'])
      .optional(),
    insurance_risk_score: z.number().optional(),
    safety_score: z.number().optional(),
    // Merged into existing assessment_data JSON when present
    assessment_data_patch: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const PATCH = withApiHandler(
  { rateLimit: { maxRequests: 30 } },
  async (request, { user, params }) => {
    const assessmentId = params.id as string;

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      throw new BadRequestError('Invalid JSON body');
    }

    const parsed = patchSchema.safeParse(raw);
    if (!parsed.success) {
      const errors = parsed.error.issues.map((e) => ({
        field: e.path.join('.'),
        message: e.message,
      }));
      return NextResponse.json(
        { error: 'Validation failed', errors },
        { status: 400 }
      );
    }

    // Verify ownership BEFORE mutating — RLS enforces this too, but a
    // pre-flight check gives a clean 403 instead of a confusing
    // "0 rows updated" silent no-op.
    const { data: existing } = await serverSupabase
      .from('building_assessments')
      .select('id, user_id, assessment_data')
      .eq('id', assessmentId)
      .maybeSingle();

    if (!existing) {
      throw new NotFoundError('Assessment not found');
    }
    if (existing.user_id !== user.id) {
      throw new ForbiddenError('You do not own this assessment');
    }

    const update: Record<string, unknown> = {};
    const data = parsed.data;
    // The owner/mobile flow may persist AI output and mark it for review, but
    // it must not self-approve a survey result. Terminal validation states
    // are reserved for the admin moderation endpoint.
    if (
      data.validation_status === 'completed' ||
      data.validation_status === 'validated'
    ) {
      throw new ForbiddenError(
        'Only an administrator can mark an assessment as validated'
      );
    }
    if (data.validation_status !== undefined)
      update.validation_status = data.validation_status;
    if (data.damage_type !== undefined) update.damage_type = data.damage_type;
    if (data.damage_type_canonical !== undefined)
      update.damage_type_canonical = data.damage_type_canonical;
    if (data.severity !== undefined) update.severity = data.severity;
    if (data.confidence !== undefined) update.confidence = data.confidence;
    if (data.urgency !== undefined) update.urgency = data.urgency;
    if (data.insurance_risk_score !== undefined)
      update.insurance_risk_score = data.insurance_risk_score;
    if (data.safety_score !== undefined)
      update.safety_score = data.safety_score;

    if (data.assessment_data_patch) {
      const existingData =
        (existing.assessment_data as Record<string, unknown> | null) ?? {};
      update.assessment_data = {
        ...existingData,
        ...data.assessment_data_patch,
      };
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ success: true, updated: 0 });
    }

    const { error: updateError } = await serverSupabase
      .from('building_assessments')
      .update(update)
      .eq('id', assessmentId)
      .eq('user_id', user.id);

    if (updateError) {
      logger.error('Failed to patch assessment status', updateError, {
        service: 'assessments',
        assessmentId,
      });
      return NextResponse.json(
        { error: 'Failed to update assessment status' },
        { status: 500 }
      );
    }

    logger.info('Assessment status patched', {
      service: 'assessments',
      assessmentId,
      userId: user.id,
      keys: Object.keys(update),
    });

    return NextResponse.json({ success: true, updated: 1 });
  }
);
