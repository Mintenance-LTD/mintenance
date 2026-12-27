import { assessmentProvider } from '@/lib/services/building-surveyor/qa-photo-gateway';
import { extractAssessmentPath, resignAssessmentUrls } from '@/lib/api/assessment-storage';
import { buildingAssessRequestSchema } from '@/lib/validation/schemas-building';
import { rateLimiter } from '@/lib/rate-limiter';
import { PhotoRecaptureError } from '@/lib/services/building-surveyor/recapture-guidance';
import { NextResponse, after } from 'next/server';
import type { Phase1BuildingAssessment } from '@/lib/services/building-surveyor/types';
import crypto from 'crypto';
import {
  logger,
  isAssessmentUnassessable,
  requireAssessmentEvidence,
  InsufficientEvidenceError,
} from '@mintenance/shared';

import { LRUCache } from 'lru-cache';
import { withApiHandler } from '@/lib/api/with-api-handler';
import { getClientIp } from '@/lib/request-ip';
import { canonicalizeDamageType } from '@/lib/services/building-surveyor/normalization-utils';
import { BadRequestError, ServiceUnavailableError } from '@/lib/errors/api-error';
import { checkAICostBudget } from '@/lib/ai/cost-budget';
import { loadDependencies } from './_deps';
import { validateImageUrls } from './_image-validation';
import { authorizeAssessmentAnchors } from './_anchor-authorization';
import { assessVisibleEvidence } from './_observe-assessment';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300; // Vision-language assessment can take up to 5 min

// Environment configuration for A/B testing
const AB_TEST_ENABLED = process.env.AB_TEST_ENABLED === 'true';
const AB_TEST_SHADOW_MODE = process.env.AB_TEST_SHADOW_MODE === 'true';
const AB_TEST_ROLLOUT_PERCENT = parseFloat(
  process.env.AB_TEST_ROLLOUT_PERCENT || '0'
);
const AB_TEST_EXPERIMENT_ID = process.env.AB_TEST_EXPERIMENT_ID;

// LRU cache for building assessments (in-memory, fast duplicate detection)
const CACHE_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_CACHE_SIZE = 200;

const assessmentCache = new LRUCache<string, Phase1BuildingAssessment>({
  max: MAX_CACHE_SIZE,
  ttl: CACHE_TTL,
  updateAgeOnGet: true,
  allowStale: false,
});

// In-flight coalescing: cacheKey -> epoch ms the owning request started.
// The LRU + DB caches only help AFTER the first request writes its row, so
// concurrent identical-image assessments (job-create preview + post-submit
// attach + re-run all fire the same images) each ran the full GPT pipeline.
// Verified live 2026-06-13: one cache_key produced 2 shadow comparisons.
// Vercel Fluid Compute reuses one instance across concurrent requests, so a
// module-level marker lets late arrivals wait for the owner's row instead of
// recomputing. TTL self-heals if an owner dies before cleanup; the guard can
// only save work, never block a genuinely new assessment.
const inFlightCacheKeys = new Map<string, number>();
const INFLIGHT_TTL_MS = 90_000;
const INFLIGHT_POLL_MS = 1_500;
const INFLIGHT_MAX_POLLS = 16; // ~24s ceiling, well under maxDuration (300s)

function generateCacheKey(input: {
  userId: string;
  imageUrls: string[];
  context: unknown;
  jobId?: string;
  propertyId?: string;
  domain?: string;
  gps: unknown;
  roomMetadata: unknown;
}): string {
  // Include every request value that can affect the assessment. In particular,
  // never share assessment data across users or property anchors: the result
  // may contain context-derived and property-pattern information.
  const canonicalInput = JSON.stringify({
    ...(assessmentProvider() === 'qa-gateway' ? { provider: 'qa-photo-v1' } : {}),
    observationProtocol:
      process.env.MINT_OBSERVATION_GATE_ENABLED === 'true'
        ? 'observation-only-v1'
        : 'legacy',
    userId: input.userId,
    imageUrls: input.imageUrls,
    context: input.context ?? null,
    jobId: input.jobId ?? null,
    propertyId: input.propertyId ?? null,
    domain: input.domain ?? null,
    gps: input.gps ?? null,
    roomMetadata: input.roomMetadata ?? null,
  });

  // SHA-256 hex is exactly 64 chars, which fits the VARCHAR(64) cache_key column.
  // The table name (building_assessments) provides the namespace implicitly.
  return crypto.createHash('sha256').update(canonicalInput).digest('hex');
}

/**
 * GET /api/building-surveyor/assess
 * Get cache statistics (admin only)
 */
export const GET = withApiHandler({ roles: ['admin'] }, async (_request) => {
  try {
    await loadDependencies();
  } catch (importError) {
    return NextResponse.json(
      {
        error: 'Service temporarily unavailable',
        details:
          importError instanceof Error
            ? importError.message
            : 'Module load failure',
      },
      { status: 503 }
    );
  }

  return NextResponse.json({
    size: assessmentCache.size,
    maxSize: MAX_CACHE_SIZE,
    utilizationPercent: Math.round(
      (assessmentCache.size / MAX_CACHE_SIZE) * 100
    ),
    ttlDays: 7,
    estimatedMonthlySavings: {
      gpt4VisionCallsSaved: Math.round(assessmentCache.size * 0.35),
      costSavedUSD: (Math.round(assessmentCache.size * 0.35) * 0.01).toFixed(2),
    },
  });
});

/**
 * POST /api/building-surveyor/assess
 * Assess building damage from photos using GPT-4 Vision
 * OWASP Security: Rate limited to prevent API cost abuse
 */
export const POST = withApiHandler(
  { auth: true, rateLimit: false },
  async (request, { user }) => {
    // Custom rate limit for expensive AI operations (5/min)
    // SECURITY: Use authenticated user ID as primary identifier (not spoofable x-forwarded-for)
    const identifier = user.id || getClientIp(request);

    const rateLimitResult = await rateLimiter.checkRateLimit({
      identifier: `building-surveyor:${identifier}`,
      windowMs: 60000,
      maxRequests: 5,
    });

    if (!rateLimitResult.allowed) {
      logger.warn('Building surveyor rate limit exceeded', {
        service: 'building-surveyor-api',
        identifier,
      });
      return NextResponse.json(
        { error: 'Too many requests. Please try again later.' },
        {
          status: 429,
          headers: {
            'X-RateLimit-Limit': '5',
            'X-RateLimit-Remaining': String(rateLimitResult.remaining),
            'Retry-After': String(rateLimitResult.retryAfter || 60),
          },
        }
      );
    }

    // Sprint 5.3: per-user AI cost cap. Rate limit is the sprint cadence;
    // this is the rolling-window budget guard. Checking ai_service_costs
    // for the last 24h / 30d sum and rejecting if over cap.
    const budget = await checkAICostBudget(user.id);
    if (!budget.allowed) {
      if (budget.reason === 'check_failed') {
        return NextResponse.json(
          { error: 'AI usage budget is temporarily unavailable.' },
          { status: 503 }
        );
      }
      logger.warn('Building surveyor cost cap reached', {
        service: 'building-surveyor-api',
        userId: user.id,
        reason: budget.reason,
        spent: budget.spent,
        limits: budget.limits,
      });
      return NextResponse.json(
        {
          error:
            budget.reason === 'monthly_cap_exceeded'
              ? 'Monthly AI usage limit reached. Please contact support to increase your quota.'
              : 'Daily AI usage limit reached. Please try again tomorrow or contact support.',
          code: budget.reason,
        },
        { status: 429 }
      );
    }

    const body = await request.json();
    const validationResult = buildingAssessRequestSchema.safeParse(body);
    if (!validationResult.success)
      throw new BadRequestError('Invalid request');

    const {
      imageUrls,
      context,
      jobId: bodyJobId,
      propertyId: bodyPropertyId,
      domain: bodyDomain,
      gps: bodyGps,
      roomMetadata: bodyRoomMetadata,
    } = validationResult.data;

    // SECURITY: HTTPS + SSRF validation extracted to _image-validation.ts
    validateImageUrls(imageUrls, {
      BadRequestError,
      logger,
      userId: user.id,
    });

    // SEC-001 (CWE-639): the jobId/propertyId anchors must belong to the
    // caller — the row is persisted via the service-role client (no RLS).
    await authorizeAssessmentAnchors({
      userId: user.id,
      jobId: bodyJobId,
      propertyId: bodyPropertyId,
      service: 'building-surveyor-api',
    });

    // Check in-memory cache first
    const cacheKey = generateCacheKey({
      userId: user.id,
      imageUrls,
      context,
      jobId: bodyJobId,
      propertyId: bodyPropertyId,
      domain: bodyDomain,
      gps: bodyGps,
      roomMetadata: bodyRoomMetadata,
    });
    const provider = assessmentProvider();
    if (provider === 'disabled') {
      return NextResponse.json(
        { code: 'PHOTO_CHECK_DISABLED', error: 'Photo analysis is not enabled. You can continue without it.' },
        { status: 503 }
      );
    }
    if (provider === 'qa-gateway') {
      if (validationResult.data.analysisConsent !== 'quick-photos-v1')
        throw new BadRequestError('Choose Check photos or Send for analysis to start a check.');
      if (imageUrls.some(url => !extractAssessmentPath(url)?.startsWith('quick-ai/' + user.id + '/')))
        throw new BadRequestError('Select photos uploaded for your own check.');
      const photos = await resignAssessmentUrls(imageUrls, 600);
      if (photos.length !== imageUrls.length)
        throw new BadRequestError('Some photos are no longer available.');
      return NextResponse.json(
        await assessVisibleEvidence({
          userId: user.id,
          imageUrls: photos,
          cacheKey,
          apiKey: null,
          jobId: bodyJobId,
          propertyId: bodyPropertyId,
          domain: bodyDomain,
        })
      );
    }

    // Only the direct-provider flow needs the full survey pipeline.
    let deps: Awaited<ReturnType<typeof loadDependencies>>;
    try {
      deps = await loadDependencies();
    } catch {
      return NextResponse.json({error:'Service temporarily unavailable'}, {status:503});
    }
    const config = deps.getConfig();
    const apiKey = config.openaiApiKey?.trim();
    if (!apiKey) throw new ServiceUnavailableError('Visual assessment service is unavailable');
    if (process.env.MINT_OBSERVATION_GATE_ENABLED === 'true') {
      return NextResponse.json(
        await assessVisibleEvidence({
          userId: user.id,
          imageUrls,
          cacheKey,
          apiKey,
          jobId: bodyJobId,
          propertyId: bodyPropertyId,
          domain: bodyDomain,
        })
      );
    }
    const memoryAssessment = assessmentCache.get(cacheKey);
    if (memoryAssessment && !isAssessmentUnassessable(memoryAssessment)) {
      deps.logger.info('Building assessment cache hit (in-memory)', {
        service: 'building-surveyor-api',
        userId: user.id,
        cacheSource: 'memory',
      });
      return NextResponse.json({
        ...memoryAssessment,
        cached: true,
        cacheSource: 'memory',
      });
    }

    // Check database cache
    const { data: cachedAssessment } = await deps.serverSupabase
      .from('building_assessments')
      .select('id, assessment_data, created_at')
      .eq('cache_key', cacheKey)
      .gt(
        'created_at',
        new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
      )
      .single();

    // Validate the cached data is complete (not just an empty placeholder `{}`)
    const cachedData = cachedAssessment?.assessment_data as
      | Record<string, unknown>
      | undefined;
    if (cachedData?.damageAssessment && !isAssessmentUnassessable(cachedData)) {
      deps.logger.info('Building assessment cache hit (database)', {
        service: 'building-surveyor-api',
        userId: user.id,
        cacheSource: 'database',
      });
      const cachedResponse = {
        ...cachedAssessment!.assessment_data,
        assessmentId: cachedAssessment!.id,
      };
      assessmentCache.set(cacheKey, cachedResponse);
      return NextResponse.json({
        ...cachedResponse,
        cached: true,
        cacheSource: 'database',
      });
    }

    // ── In-flight coalescing ──────────────────────────────────────────────
    // If an identical-image assessment is already running on this instance,
    // wait briefly for its freshly-written row rather than re-running the GPT
    // pipeline. Bounded wait: on timeout we fall through and compute normally,
    // so this can only save duplicate work — never block a real assessment.
    const ownerStartedAt = inFlightCacheKeys.get(cacheKey);
    if (ownerStartedAt && Date.now() - ownerStartedAt < INFLIGHT_TTL_MS) {
      for (let attempt = 0; attempt < INFLIGHT_MAX_POLLS; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, INFLIGHT_POLL_MS));
        const { data: coalesced } = await deps.serverSupabase
          .from('building_assessments')
          .select('id, assessment_data')
          .eq('cache_key', cacheKey)
          .single();
        const coalescedData = coalesced?.assessment_data as
          | Record<string, unknown>
          | undefined;
        if (
          coalescedData?.damageAssessment &&
          !isAssessmentUnassessable(coalescedData)
        ) {
          assessmentCache.set(cacheKey, {
            ...coalescedData,
            assessmentId: coalesced!.id,
          } as unknown as Phase1BuildingAssessment);
          deps.logger.info('Assessment coalesced to in-flight request', {
            service: 'building-surveyor-api',
            userId: user.id,
          });
          return NextResponse.json({
            ...coalescedData,
            assessmentId: coalesced!.id,
            cached: true,
            cacheSource: 'coalesced',
          });
        }
        // Owner cleared its marker without writing a row (it errored) — stop
        // waiting and compute ourselves.
        if (!inFlightCacheKeys.has(cacheKey)) break;
      }
      // Fell through (owner too slow or failed): proceed to compute normally.
    }
    // Claim ownership for this cacheKey; release after the response is sent.
    // No await sits between the get-check above and this set, so at most one
    // owner exists per instance. after() runs on every return path; the TTL
    // covers the throw-before-cleanup case.
    inFlightCacheKeys.set(cacheKey, Date.now());
    after(() => inFlightCacheKeys.delete(cacheKey));

    // A/B Testing Integration (if enabled)
    if (AB_TEST_ENABLED && AB_TEST_EXPERIMENT_ID) {
      const enrollmentHash = deps.hashString(
        `${user.id}_${AB_TEST_EXPERIMENT_ID}`
      );
      const enrollmentBucket = enrollmentHash % 100;

      if (enrollmentBucket < AB_TEST_ROLLOUT_PERCENT) {
        deps.logger.info('A/B test enrollment', {
          service: 'building-surveyor-api',
          userId: user.id,
          experimentId: AB_TEST_EXPERIMENT_ID,
          bucket: enrollmentBucket,
        });

        try {
          const abTest = new deps.ABTestIntegration(AB_TEST_EXPERIMENT_ID);
          const assessmentId = crypto.randomUUID();

          const abResult = await abTest.assessDamageWithABTest({
            assessmentId,
            userId: user.id,
            imageUrls,
            propertyType: context?.propertyType || 'residential',
            // Numeric check, not `|| 50`: a property built this year has age 0,
            // which is falsy, so a new build was being handed to the experiment
            // as 50 years old. 50 remains the fallback for a genuinely unknown
            // age — it is only no longer allowed to overwrite a real zero.
            propertyAge:
              typeof context?.ageOfProperty === 'number' &&
              Number.isFinite(context.ageOfProperty) &&
              context.ageOfProperty >= 0
                ? context.ageOfProperty
                : 50,
            region: context?.location || 'unknown',
          });

          if (AB_TEST_SHADOW_MODE) {
            deps.logger.info('A/B shadow mode - forcing human review', {
              service: 'building-surveyor-api',
              assessmentId,
              decision: abResult.decision,
              arm: abResult.arm,
            });
          } else {
            if (!abResult.requiresHumanReview && abResult.aiResult) {
              requireAssessmentEvidence({
                ...abResult.aiResult,
                confidence: abResult.aiResult.fusionMean * 100,
              });
              deps.logger.info('A/B automated assessment', {
                service: 'building-surveyor-api',
                assessmentId,
                arm: abResult.arm,
              });

              const abCacheKey = generateCacheKey({
                userId: user.id,
                imageUrls,
                context,
                jobId: bodyJobId,
                propertyId: bodyPropertyId,
                domain: bodyDomain,
                gps: bodyGps,
                roomMetadata: bodyRoomMetadata,
              });
              await deps.serverSupabase.from('building_assessments').insert({
                user_id: user.id,
                job_id: bodyJobId ?? null,
                cache_key: abCacheKey,
                damage_type: abResult.aiResult.predictedDamageType,
                severity: abResult.aiResult.predictedSeverity,
                confidence: Math.round(abResult.aiResult.fusionMean * 100),
                safety_score: abResult.aiResult.predictedSafetyCritical
                  ? 50
                  : 80,
                compliance_score: 80,
                insurance_risk_score: 50,
                urgency: 'monitor',
                assessment_data: abResult.aiResult as unknown as Record<
                  string,
                  unknown
                >,
                validation_status: 'validated',
                created_at: new Date().toISOString(),
              });

              return NextResponse.json({
                ...abResult.aiResult,
                abTestMetadata: {
                  arm: abResult.arm,
                  decision: abResult.decision,
                  automated: true,
                  decisionTimeSeconds: abResult.decisionTimeSeconds,
                },
              });
            }
          }
        } catch (abError) {
          if (abError instanceof InsufficientEvidenceError) throw abError;
          deps.logger.error(
            'A/B test error - falling back to standard flow',
            abError,
            { service: 'building-surveyor-api', userId: user.id }
          );
        }
      }
    }

    // Standard flow
    // The same assessment can be retried after an outage. Keep each source
    // index once so correction references survive a successful retry.
    const preservePhotos = async (assessmentId: string) => {
      try {
        const { data: savedImages, error: readImagesError } =
          await deps.serverSupabase
            .from('assessment_images')
            .select('image_index')
            .eq('assessment_id', assessmentId);
        if (!readImagesError) {
          const existingIndexes = new Set(
            (savedImages ?? []).map((image) => image.image_index)
          );
          const missingImages = imageUrls
            .map((url, index) => ({
              assessment_id: assessmentId,
              image_url: url,
              image_index: index,
            }))
            .filter((image) => !existingIndexes.has(image.image_index));
          if (missingImages.length) {
            const { error: imageSaveError } = await deps.serverSupabase
              .from('assessment_images')
              .insert(missingImages);
            if (imageSaveError)
              deps.logger.error(
                'Unable to save assessment source photos',
                imageSaveError
              );
          }
        } else
          deps.logger.error(
            'Unable to read assessment source photos',
            readImagesError
          );
      } catch (error) {
        deps.logger.error('Unable to preserve assessment photos', error);
      }
    };

    let assessment: Phase1BuildingAssessment;
    let assessmentIdForImages: string | null = null;

    if (config.useHybridInference) {
      assessment = (await deps.HybridInferenceService.assessDamage(
        imageUrls,
        context
      )) as unknown as Phase1BuildingAssessment;
      requireAssessmentEvidence(assessment);
      deps.logger.info('Assessment service used', {
        service: 'building-surveyor-api',
        inferenceType: 'hybrid',
        userId: user.id,
      });
    } else {
      const domain = bodyDomain ?? 'building';
      const { data: placeholderRow, error: insertError } =
        await deps.serverSupabase
          .from('building_assessments')
          .insert({
            user_id: user.id,
            job_id: bodyJobId ?? null,
            property_id: bodyPropertyId ?? null,
            cache_key: cacheKey,
            domain,
            damage_type: 'general_damage',
            severity: 'early', // DB column stores progression ('early'|'midway'|'full'), not damageAssessment.severity
            confidence: 0,
            safety_score: 50,
            compliance_score: 50,
            insurance_risk_score: 50,
            urgency: 'monitor',
            assessment_data: {},
            validation_status: 'pending',
            ...(bodyGps
              ? {
                  latitude: bodyGps.latitude,
                  longitude: bodyGps.longitude,
                }
              : {}),
            ...(bodyRoomMetadata ? { room_metadata: bodyRoomMetadata } : {}),
            created_at: new Date().toISOString(),
          })
          .select('id')
          .single();

      let assessmentId: string;
      if (insertError?.code === '23505') {
        // Stale placeholder row exists (cache_key unique constraint hit on re-run) — fetch its id and reuse it.
        const { data: existingRow, error: fetchError } =
          await deps.serverSupabase
            .from('building_assessments')
            .select('id')
            .eq('cache_key', cacheKey)
            .single();

        if (fetchError || !existingRow?.id) {
          deps.logger.error(
            'Failed to locate existing assessment row after duplicate key conflict',
            { service: 'building-surveyor-api' }
          );
          throw new Error('Failed to create assessment');
        }

        deps.logger.info('Reusing stale placeholder row for re-run', {
          service: 'building-surveyor-api',
          assessmentId: existingRow.id,
        });
        assessmentId = existingRow.id;
      } else if (insertError || !placeholderRow?.id) {
        deps.logger.error('Failed to create placeholder assessment row', {
          service: 'building-surveyor-api',
          error: insertError,
        });
        throw new Error('Failed to create assessment');
      } else {
        assessmentId = placeholderRow.id;
      }

      assessmentIdForImages = assessmentId;

      // Auto-fetch before photos from job_photos_metadata for before/after comparison.
      // Up to 2 before images are retrieved so the total stays within the 4-image limit.
      let beforeImageUrls: string[] | undefined;
      if (bodyJobId) {
        const { data: beforePhotos } = await deps.serverSupabase
          .from('job_photos_metadata')
          .select('photo_url')
          .eq('job_id', bodyJobId)
          .eq('photo_type', 'before')
          .limit(2);
        if (beforePhotos && beforePhotos.length > 0) {
          beforeImageUrls = (beforePhotos as Array<{ photo_url: string }>)
            .map((p) => p.photo_url)
            .filter(Boolean);
        }
      }

      const agentResult = await deps
        .runAgent({
          assessmentId,
          imageUrls,
          userId: user.id,
          context:
            context || beforeImageUrls?.length
              ? {
                  ...(context
                    ? {
                        propertyType: context.propertyType,
                        ageOfProperty: context.ageOfProperty,
                        location: context.location,
                        propertyDetails: context.propertyDetails,
                      }
                    : {}),
                  ...(beforeImageUrls?.length ? { beforeImageUrls } : {}),
                }
              : undefined,
          jobId: bodyJobId,
          propertyId: bodyPropertyId,
          domain,
        })
        .catch(async (error: unknown) => {
          if (error instanceof ServiceUnavailableError) {
            const { error: saveError } = await deps.serverSupabase
              .from('building_assessments')
              .update({
                validation_status: 'ai_analysis_failed',
                assessment_data: {
                  analysis: {
                    state: 'failed',
                    retryable: true,
                    errorCode: error.code,
                  },
                },
              })
              .eq('id', assessmentId)
              .eq('user_id', user.id);
            if (saveError)
              deps.logger.error('Unable to save service outage', saveError);
            await preservePhotos(assessmentId);
          } else if (error instanceof InsufficientEvidenceError) {
            const { error: saveError } = await deps.serverSupabase
              .from('building_assessments')
              .update({
                validation_status: 'ai_analysis_failed',
                assessment_data: {
                  outcome: 'insufficient_evidence',
                  evidenceSufficient: false,
                  analysis: {
                    state: 'insufficient_evidence',
                    errorCode: error.code,
                    retryable: false,
                    ...(error instanceof PhotoRecaptureError
                      ? { captureIssue: error.captureIssue }
                      : {}),
                  },
                },
              })
              .eq('id', assessmentId)
              .eq('user_id', user.id);
            if (saveError)
              deps.logger.error(
                'Unable to save insufficient evidence outcome',
                saveError
              );
            await preservePhotos(assessmentId);
          }
          throw error;
        });
      assessment = agentResult.assessment;
      requireAssessmentEvidence(assessment);

      const validationStatus =
        agentResult.needsReview === true
          ? 'needs_review'
          : assessment.decisionResult?.decision === 'automate' &&
              process.env.SHADOW_MODE_ENABLED !== 'true'
            ? 'validated'
            : process.env.SHADOW_MODE_ENABLED === 'true' &&
                assessment.decisionResult?.decision === 'automate'
              ? 'pending_shadow'
              : 'pending';

      const canonicalType = canonicalizeDamageType(
        assessment.damageAssessment.damageType
      );

      await deps.serverSupabase
        .from('building_assessments')
        .update({
          damage_type: assessment.damageAssessment.damageType,
          damage_type_canonical: canonicalType,
          severity: assessment.damageAssessment.severity,
          confidence: assessment.damageAssessment.confidence,
          safety_score: assessment.safetyHazards.overallSafetyScore,
          compliance_score: assessment.compliance.complianceScore,
          insurance_risk_score: assessment.insuranceRisk.riskScore,
          urgency: assessment.urgency.urgency,
          assessment_data: assessment as unknown as Record<string, unknown>,
          validation_status: validationStatus,
          recommended_trades:
            assessment.contractorAdvice.recommendedTrades || [],
        })
        .eq('id', assessmentId);

      deps.logger.info('Assessment service used', {
        service: 'building-surveyor-api',
        inferenceType: 'agent',
        userId: user.id,
        assessmentId,
      });
    }

    if (assessmentIdForImages) {
      assessment.assessmentId = assessmentIdForImages;
      await preservePhotos(assessmentIdForImages);
    }

    const shadowModeEnabled = process.env.SHADOW_MODE_ENABLED === 'true';
    const shouldAutomate =
      assessment.decisionResult?.decision === 'automate' && !shadowModeEnabled;

    if (shouldAutomate && assessment.decisionResult) {
      deps.logger.info('Automated assessment (Safe-LUCB)', {
        service: 'building-surveyor-api',
        userId: user.id,
        decision: assessment.decisionResult.decision,
      });
      assessmentCache.set(cacheKey, assessment);
      return NextResponse.json(assessment);
    }

    try {
      if (config.useHybridInference && !assessmentIdForImages) {
        const hybridCanonicalType = canonicalizeDamageType(
          assessment.damageAssessment.damageType
        );
        await deps.serverSupabase.from('building_assessments').insert({
          user_id: user.id,
          job_id: bodyJobId ?? null,
          property_id: bodyPropertyId ?? null,
          cache_key: cacheKey,
          domain: bodyDomain ?? 'building',
          damage_type: assessment.damageAssessment.damageType,
          damage_type_canonical: hybridCanonicalType,
          severity: assessment.damageAssessment.severity,
          confidence: assessment.damageAssessment.confidence,
          safety_score: assessment.safetyHazards.overallSafetyScore,
          compliance_score: assessment.compliance.complianceScore,
          insurance_risk_score: assessment.insuranceRisk.riskScore,
          urgency: assessment.urgency.urgency,
          assessment_data: assessment as unknown as Record<string, unknown>,
          recommended_trades:
            assessment.contractorAdvice.recommendedTrades || [],
          validation_status:
            shadowModeEnabled &&
            assessment.decisionResult?.decision === 'automate'
              ? 'pending_shadow'
              : 'pending',
          created_at: new Date().toISOString(),
        });
      }

      const savedAssessmentId =
        assessmentIdForImages ??
        (
          await deps.serverSupabase
            .from('building_assessments')
            .select('id')
            .eq('cache_key', cacheKey)
            .single()
        ).data?.id;

      if (savedAssessmentId) {
        assessment.assessmentId = savedAssessmentId;
        // Images already saved above (before early-return check).
        // Only save here for hybrid inference path where assessmentIdForImages was null.
        if (!assessmentIdForImages) {
          await deps.serverSupabase.from('assessment_images').insert(
            imageUrls.map((url, index) => ({
              assessment_id: savedAssessmentId,
              image_url: url,
              image_index: index,
            }))
          );
        }

        // Shadow-mode data collection: record GPT-4o teacher output to
        // gpt4_training_labels AND run the student VLM shadow comparison.
        // This must live HERE: the prod request path is runAgent ->
        // BuildingSurveyorService -> stages, which never reaches
        // AssessmentOrchestrator's captureTrainingDataAsync (the only other
        // shadow trigger). And it must be wrapped in after(): Vercel freezes
        // the instance the moment the response is sent, which killed every
        // fire-and-forget capture (1 row in gpt4_training_labels after 473
        // assessments; 0 shadow rows ever). after() keeps the instance alive
        // until this finishes — maxDuration=300s leaves ample headroom for
        // the student's 60-90s Modal cold start.
        const teacherAssessment = assessment;
        after(async () => {
          await deps.KnowledgeDistillationService.recordGPT4Output(
            savedAssessmentId,
            teacherAssessment,
            imageUrls,
            context
              ? {
                  location: context.location,
                  propertyType: context.propertyType,
                  ageOfProperty: context.ageOfProperty,
                  propertyDetails: context.propertyDetails,
                }
              : undefined
          ).catch((err) => {
            deps.logger.warn('Training data capture failed (non-critical)', {
              service: 'building-surveyor-api',
              assessmentId: savedAssessmentId,
              error: err instanceof Error ? err.message : String(err),
            });
          });

          if (process.env.MINT_AI_VLM_ENDPOINT && config.openaiApiKey) {
            try {
              const [{ StudentShadowService }, { PromptBuilder }] =
                await Promise.all([
                  import('@/lib/services/building-surveyor/distillation/StudentShadowService'),
                  import('@/lib/services/building-surveyor/orchestration/PromptBuilder'),
                ]);
              const shadowMessages = PromptBuilder.buildMessages(
                imageUrls,
                context,
                teacherAssessment.evidence?.roboflowDetections ?? [],
                teacherAssessment.evidence?.visionAnalysis ?? null
              );
              await StudentShadowService.runShadowComparison(
                savedAssessmentId,
                imageUrls,
                teacherAssessment,
                // Same structural cast as AssessmentOrchestrator's shadow path
                shadowMessages as import('@/lib/services/building-surveyor/generator/AssessmentGenerator').GeneratorMessage[],
                config.openaiApiKey
              );
            } catch (err) {
              deps.logger.warn('Shadow comparison failed (non-critical)', {
                service: 'building-surveyor-api',
                assessmentId: savedAssessmentId,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }
        });

        const autoValidationResult =
          await deps.DataCollectionService.autoValidateIfHighConfidence(
            assessment,
            savedAssessmentId
          );
        deps.logger.info(
          autoValidationResult.autoValidated
            ? 'Assessment auto-validated'
            : 'Assessment requires human review',
          {
            service: 'building-surveyor-api',
            assessmentId: savedAssessmentId,
            userId: user.id,
            reason: autoValidationResult.reason,
          }
        );
      }
    } catch (dbError) {
      deps.logger.warn('Database error saving assessment', {
        service: 'building-surveyor-api',
        error: dbError,
      });
    }

    deps.logger.info('Building assessment completed', {
      service: 'building-surveyor-api',
      userId: user.id,
      damageType: assessment.damageAssessment.damageType,
    });

    // Cross-property pattern correlation: connect defects from previous assessments on the same property
    if (bodyPropertyId && assessment.damageAssessment.damageType) {
      try {
        const { correlatePropertyPatterns } =
          await import('@/lib/services/building-surveyor/PropertyPatternCorrelation');
        const patternInsights = await correlatePropertyPatterns(
          bodyPropertyId,
          assessment.damageAssessment.damageType
        );
        if (patternInsights) {
          assessment.patternInsights = patternInsights;
          deps.logger.info('Property pattern correlation attached', {
            service: 'building-surveyor-api',
            propertyId: bodyPropertyId,
            connectedDefects: patternInsights.connectedDefects,
          });
        }
      } catch (patternError) {
        // Non-fatal — pattern correlation failure should never block an assessment
        deps.logger.warn('Property pattern correlation failed', {
          service: 'building-surveyor-api',
          error: patternError,
        });
      }
    }

    assessmentCache.set(cacheKey, assessment);
    return NextResponse.json(assessment);
  }
);
