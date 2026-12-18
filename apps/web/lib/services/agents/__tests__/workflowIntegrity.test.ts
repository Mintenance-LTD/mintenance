import { vi, describe, it, expect, beforeEach } from 'vitest';
import { workflowCoverage } from '@/lib/ai/workflow-coverage';
import { compareOffers } from '../read-bids';
import { verificationStatus } from '../escrow/photo-verification';
import { persistPrediction } from '../predictive/persist-prediction';
import { AgentLogger } from '../AgentLogger';
const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.unmock('@/lib/services/agents/AgentLogger');
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: { from } }));
beforeEach(() => vi.clearAllMocks());

describe('advisory workflows', () => {
  it('only recommends qualifying offers with verified criteria', () => {
    const bids = [
      { id: 'a', contractor_id: 'a', amount: 10 },
      { id: 'b', contractor_id: 'b', amount: 25 },
    ];
    const ratings = new Map([['b', [4, 5]]]);
    const credentials = new Map([['b', new Set(['registered'])]]);
    const filters = { requiredCertifications: ['Registered'], minRating: 4 };
    const result = compareOffers(bids, filters, ratings, credentials);
    expect(result.recommended).toMatchObject({ id: 'b', averageRating: 4.5 });
    expect(
      compareOffers(bids, { ...filters, maxPrice: 20 }, ratings, credentials)
        .recommended
    ).toBeNull();
    expect(
      compareOffers(bids, filters, ratings, new Map()).recommended
    ).toBeNull();
    expect(compareOffers([], {}, ratings, credentials).recommended).toBeNull();
  });
  it('preserves manual review on missing evidence or unresolved concerns', () => {
    const fallback = {
      completionIndicators: [],
      matchesDescription: false,
      qualityScore: 0.5,
      concerns: ['Unavailable'],
      recommendation: 'manual_review' as const,
    };
    expect(verificationStatus(fallback)).toBe('manual_review');
    const complete = {
      ...fallback,
      qualityScore: 1,
      matchesDescription: true,
      recommendation: 'verified' as const,
    };
    expect(verificationStatus(complete)).toBe('manual_review');
    expect(
      verificationStatus({
        ...complete,
        concerns: [],
        completionIndicators: ['finished'],
      })
    ).toBe('verified');
    expect(verificationStatus({ ...complete, recommendation: 'failed' })).toBe(
      'failed'
    );
  });
  it('deduplicates identical daily forecasts and never marks advice as applied', async () => {
    const inserted: Record<string, unknown>[] = [];
    from.mockImplementation(() => ({
      insert: (payload: Record<string, unknown>) => {
        inserted.push(payload);
        return {
          select: () => ({
            single: async () => ({
              data: { id: 'prediction-id' },
              error: null,
            }),
          }),
        };
      },
    }));
    const risk = {
      probability: 70,
      severity: 'high' as const,
      userId: 'user',
      reasoning: 'example',
    };
    const run = (probability: number) =>
      persistPrediction('predictive', new Map(), 'job', 'no-show', {
        ...risk,
        probability,
      });
    expect((await run(70)).success).toBe(true);
    await run(70);
    await run(80);
    expect(inserted[0]).toMatchObject({
      applied: false,
      idempotency_key: expect.any(String),
    });
    expect(inserted[1]).toMatchObject({
      action_taken: null,
      idempotency_key: inserted[0].idempotency_key,
    });
    expect(inserted[2].idempotency_key).toEqual(inserted[0].idempotency_key);
    expect(inserted[4].idempotency_key).not.toEqual(
      inserted[0].idempotency_key
    );
  });
  it('recovers an existing prediction without updating its outcome', async () => {
    const eq = vi.fn(() => ({
      single: async () => ({ data: { id: 'original' } }),
    }));
    from.mockReturnValue({
      insert: () => ({
        select: () => ({ single: async () => ({ error: { code: '23505' } }) }),
      }),
      select: () => ({ eq }),
    });
    expect(
      await AgentLogger.logRiskPrediction({
        jobId: 'job',
        riskType: 'delay',
        probability: 70,
        severity: 'high',
        applied: false,
        idempotencyKey: 'key',
      })
    ).toBe('original');
    expect(eq).toHaveBeenCalledWith('idempotency_key', 'key');
  });
  it('separates recaptures, failures and recorded negative outcomes', () => {
    const failed = {
      validation_status: 'ai_analysis_failed',
      state: null,
      outcome: null,
    };
    expect(
      workflowCoverage(
        [
          failed,
          { ...failed, state: 'insufficient_evidence' },
          { ...failed, outcome: 'insufficient_evidence' },
          { ...failed, validation_status: 'pending' },
        ],
        [
          { job_id: 'job', outcome_occurred: false },
          { job_id: 'job', outcome_occurred: null },
        ]
      )
    ).toEqual({
      assessments: 4,
      needsPhotos: 2,
      otherFailures: 1,
      awaitingValidation: 1,
      jobs: 1,
      forecasts: 2,
      observed: 1,
    });
  });
});
