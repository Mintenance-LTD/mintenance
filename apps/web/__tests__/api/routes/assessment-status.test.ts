// @vitest-environment node
/**
 * Tests for GET /api/assessments/:id/status
 * Route: apps/web/app/api/assessments/[id]/status/route.ts
 *
 * This route gated its whole payload on
 *   isComplete = validation_status === 'completed' || 'validated'
 * but `validation_status` tracks HUMAN sign-off, not AI progress, and every
 * walkthrough persists as 'pending'. Live check on 2026-07-28: all 10 rows in
 * building_assessments were 'pending', so the route returned
 * `assessment: null` for 100% of assessments ever created. Assessment history
 * had nothing to render and the correction page silently showed a blank record.
 *
 * What is pinned here:
 *   - a finished-but-unvalidated survey returns its data
 *   - a genuinely-still-processing one does not
 *   - isComplete / isFailed still mean what pollers think they mean
 *   - ownership is enforced, and stored image URLs are re-signed on read
 */
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  getCurrentUserFromCookies: vi.fn(),
  getCurrentUserFromBearerToken: vi.fn(),
  rateLimiterCheckRateLimit: vi.fn(),
  supabaseFrom: vi.fn(),
  resignAssessmentUrls: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/lib/auth', () => ({
  getCurrentUserFromCookies: mocks.getCurrentUserFromCookies,
  getCurrentUserFromBearerToken: mocks.getCurrentUserFromBearerToken,
}));

vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: (...a: unknown[]) => mocks.supabaseFrom(...a) },
}));

vi.mock('@/lib/api/assessment-storage', () => ({
  resignAssessmentUrls: (...a: unknown[]) => mocks.resignAssessmentUrls(...a),
}));

vi.mock('@/lib/csrf', () => ({ requireCSRF: vi.fn() }));
vi.mock('@/lib/rate-limiter', () => ({
  rateLimiter: { checkRateLimit: mocks.rateLimiterCheckRateLimit },
}));
vi.mock('@mintenance/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mintenance/shared')>()),
  logger: mocks.logger,
  BUSINESS_RULES: {},
  RATE_LIMITS: {},
  TIME_MS: { MINUTE: 60000, HOUR: 3600000 },
}));
vi.mock('@/lib/logger', () => ({ logger: mocks.logger }));
vi.mock('@/lib/cors', () => ({ getCorsHeaders: vi.fn(() => ({})) }));

vi.mock('@/lib/errors/api-error', async () => {
  class APIError extends Error {
    constructor(
      public code: string,
      public userMessage: string,
      public statusCode: number = 500
    ) {
      super(userMessage);
      this.name = 'APIError';
    }
    toResponse() {
      return { error: { code: this.code, message: this.userMessage } };
    }
  }
  class UnauthorizedError extends APIError {
    constructor(m = 'Unauthorized') {
      super('UNAUTHORIZED', m, 401);
    }
  }
  class ForbiddenError extends APIError {
    constructor(m = 'Forbidden') {
      super('FORBIDDEN', m, 403);
    }
  }
  class NotFoundError extends APIError {
    constructor(m = 'Resource not found') {
      super('NOT_FOUND', m, 404);
    }
  }
  class BadRequestError extends APIError {
    constructor(m = 'Bad Request') {
      super('BAD_REQUEST', m, 400);
    }
  }
  return {
    APIError,
    UnauthorizedError,
    ForbiddenError,
    NotFoundError,
    BadRequestError,
    handleAPIError: vi.fn((error: unknown) => {
      const { NextResponse } = require('next/server');
      if (error instanceof APIError) {
        return NextResponse.json(error.toResponse(), {
          status: error.statusCode,
        });
      }
      return NextResponse.json({ error: 'unexpected' }, { status: 500 });
    }),
  };
});

// ---------------------------------------------------------------------------
const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ASSESSMENT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const homeowner = {
  id: USER_ID,
  email: 'h@test.com',
  role: 'homeowner' as const,
  first_name: 'T',
  last_name: 'H',
};

/** A walkthrough as it is actually persisted: results present, sign-off pending. */
function assessmentRow(over: Record<string, unknown> = {}) {
  return {
    id: ASSESSMENT_ID,
    user_id: USER_ID,
    property_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    domain: 'building',
    damage_type: 'damp',
    severity: 'significant',
    confidence: 70,
    safety_score: 60,
    compliance_score: 70,
    insurance_risk_score: 40,
    urgency: 'urgent',
    assessment_data: {
      damageAssessment: { damageType: 'water_damage', confidence: 70 },
      findings: [],
    },
    validation_status: 'pending',
    video_url: null,
    created_at: '2026-07-28T21:54:12.490Z',
    updated_at: '2026-07-28T21:54:12.490Z',
    ...over,
  };
}

/** building_assessments then assessment_images. */
function wireDb(row: Record<string, unknown> | null, images: unknown[] = []) {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === 'building_assessments') {
      return {
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: row,
              error: row ? null : { message: 'not found' },
            }),
          }),
        }),
      };
    }
    return {
      select: () => ({
        eq: () => ({ order: async () => ({ data: images, error: null }) }),
      }),
    };
  });
}

async function get() {
  const { GET } = await import('@/app/api/assessments/[id]/status/route');
  return GET(
    new NextRequest(
      new URL(
        `/api/assessments/${ASSESSMENT_ID}/status`,
        'http://localhost:3000'
      )
    ),
    { params: Promise.resolve({ id: ASSESSMENT_ID }) }
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getCurrentUserFromCookies.mockResolvedValue(homeowner);
  mocks.getCurrentUserFromBearerToken.mockResolvedValue(null);
  mocks.rateLimiterCheckRateLimit.mockResolvedValue({
    allowed: true,
    remaining: 59,
    resetTime: Date.now() + 60000,
    retryAfter: 0,
  });
  mocks.resignAssessmentUrls.mockImplementation(async (urls: string[]) => urls);
});

describe('GET /api/assessments/:id/status', () => {
  it('returns observation-only results without exposing legacy placeholder scores', async () => {
    wireDb(
      assessmentRow({
        validation_status: 'needs_review',
        assessment_data: {
          protocol: 'observation-only-v1',
          diagnosisStatus: 'not_established',
          visualEvidence: {
            version: 'visible-evidence-v1',
            diagnosisStatus: 'not_established',
            photos: [
              {
                photoIndex: 0,
                model: 'gpt-4o',
                observation: {
                  scope: 'visible_region',
                  outcome: 'no_visible_defect',
                  crackPresent: false,
                  observations: [],
                  limitations: ['Visible surface only'],
                },
              },
            ],
          },
        },
      })
    );
    const body = await (await get()).json();
    expect(body).toMatchObject({
      isComplete: true,
      isValidated: false,
      requiresRecapture: false,
      processingStatus: 'ready',
    });
    expect(body.assessment).toMatchObject({
      confidence: null,
      safetyScore: null,
      complianceScore: null,
      insuranceRiskScore: null,
      severity: null,
      urgency: null,
    });
    expect(body.assessment.data).not.toHaveProperty('damageAssessment');
  });
  it('returns specific saved recapture guidance without exposing arbitrary stored prose', async () => {
    wireDb(
      assessmentRow({
        assessment_data: {
          analysis: {
            errorCode: 'INSUFFICIENT_EVIDENCE',
            captureIssue: { photoIndex: 1, issue: 'overexposed' },
          },
        },
      })
    );
    const body = await (await get()).json();
    expect(body.message).toContain('Photo 2:');
    expect(body.message).toContain('glare');
    expect(body.assessment).toBeNull();
    wireDb(
      assessmentRow({
        assessment_data: {
          analysis: {
            errorCode: 'INSUFFICIENT_EVIDENCE',
            captureIssue: { photoIndex: 1, issue: 'invented' },
            message: 'Unsafe arbitrary advice',
          },
        },
      })
    );
    expect((await (await get()).json()).message).not.toContain('Unsafe');
  });
  it.each([
    {
      damageAssessment: { damageType: 'no_defect', confidence: 0 },
      safetyHazards: { overallSafetyScore: 100 },
    },
    { analysis: { errorCode: 'INSUFFICIENT_EVIDENCE' } },
    {
      ai_analysis: { damageAssessment: { damageType: 'none', confidence: 0 } },
    },
  ])(
    'withholds scores and validation for unassessable saved evidence',
    async (assessment_data) => {
      wireDb(
        assessmentRow({ assessment_data, validation_status: 'validated' }),
        [{ id: 'photo', image_url: 'test' }]
      );
      const body = await (await get()).json();
      expect(body).toMatchObject({
        assessment: null,
        isComplete: false,
        isValidated: false,
        requiresRecapture: true,
        canRetry: false,
        processingStatus: 'insufficient_evidence',
      });
      expect(body.message).toContain('Retake');
    }
  );

  it('returns the survey for a pending row that already holds results', async () => {
    // The regression that made assessment history impossible: every walkthrough
    // is 'pending', and every one of them used to come back as null.
    wireDb(assessmentRow());

    const res = await get();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.assessment).not.toBeNull();
    expect(body.assessment.damageType).toBe('damp');
    expect(body.assessment.data).toEqual({
      damageAssessment: { damageType: 'water_damage', confidence: 70 },
      findings: [],
    });
  });

  it('reports analysis complete separately from human sign-off', async () => {
    wireDb(assessmentRow());

    const body = await (await get()).json();

    expect(body.status).toBe('pending');
    expect(body.isComplete).toBe(true);
    expect(body.isValidated).toBe(false);
    expect(body.processingStatus).toBe('ready');
    expect(body.isFailed).toBe(false);
  });

  it('withholds the survey while the AI is genuinely still working', async () => {
    wireDb(
      assessmentRow({ validation_status: 'processing', damage_type: null })
    );

    const body = await (await get()).json();

    expect(body.assessment).toBeNull();
  });

  it('withholds the survey for a processing row even if a damage type leaked in', async () => {
    // 'processing' is the one status that means "not ready", regardless of what
    // partial data happens to be on the row.
    wireDb(assessmentRow({ validation_status: 'processing' }));

    const body = await (await get()).json();

    expect(body.assessment).toBeNull();
  });

  it('returns nothing for a row that never produced a result', async () => {
    wireDb(
      assessmentRow({
        validation_status: 'failed',
        damage_type: null,
        assessment_data: {},
      })
    );

    const body = await (await get()).json();

    expect(body.assessment).toBeNull();
    expect(body.isFailed).toBe(true);
  });

  it('does not present default damage fields as a completed assessment', async () => {
    wireDb(
      assessmentRow({
        damage_type: 'general_damage',
        confidence: 0,
        assessment_data: {},
      })
    );
    const body = await (await get()).json();
    expect(body.assessment).toBeNull();
    expect(body.isComplete).toBe(false);
    expect(body.processingStatus).toBe('pending');
  });

  it('reads the older mobile nested response and allows retry of failed analysis', async () => {
    wireDb(
      assessmentRow({
        assessment_data: {
          ai_analysis: {
            damageAssessment: {
              damageType: 'electrical_fault',
              confidence: 87,
            },
          },
        },
      })
    );
    expect(
      (await (await get()).json()).assessment.data.damageAssessment.confidence
    ).toBe(87);
    wireDb(
      assessmentRow({
        validation_status: 'ai_analysis_failed',
        assessment_data: {},
      }),
      [{ image_url: 'https://example.com/photo.jpg', image_index: 0 }]
    );
    const failed = await (await get()).json();
    expect(failed.isFailed).toBe(true);
    expect(failed.canRetry).toBe(true);
  });

  it('returns a validated survey', async () => {
    wireDb(assessmentRow({ validation_status: 'validated' }));

    const body = await (await get()).json();

    expect(body.isComplete).toBe(true);
    expect(body.assessment.damageType).toBe('damp');
  });

  it('re-signs stored image urls and preserves their index', async () => {
    // Findings carry a sourceFrameIndex into this list, so index order is the
    // contract — a shuffled or renumbered list pairs findings with the wrong
    // photograph.
    wireDb(assessmentRow(), [
      { id: 'i0', image_url: 'quick-ai/f/0.jpg', image_index: 0 },
      { id: 'i1', image_url: 'quick-ai/f/1.jpg', image_index: 1 },
    ]);
    mocks.resignAssessmentUrls
      .mockResolvedValueOnce(['https://signed/0.jpg'])
      .mockResolvedValueOnce(['https://signed/1.jpg']);

    const body = await (await get()).json();

    expect(body.images).toEqual([
      { id: 'i0', image_url: 'https://signed/0.jpg', image_index: 0 },
      { id: 'i1', image_url: 'https://signed/1.jpg', image_index: 1 },
    ]);
  });

  it('hides another user’s assessment as a 404', async () => {
    wireDb(assessmentRow({ user_id: OTHER_ID }));

    const res = await get();

    expect(res.status).toBe(404);
  });

  it('404s when the assessment does not exist', async () => {
    wireDb(null);

    const res = await get();

    expect(res.status).toBe(404);
  });
});

describe('GET /api/assessments/availability', () => {
  async function check() {
    const { GET } = await import('@/app/api/assessments/availability/route');
    return GET(
      new NextRequest('http://localhost:3000/api/assessments/availability'),
      { params: Promise.resolve({}) }
    );
  }

  it.each([
    ['', false],
    ['  ', false],
    ['synthetic-only', true],
  ] as const)(
    'exposes only the authenticated capability for %s',
    async (key, enabled) => {
      vi.stubEnv('MINT_QA_AI_GATEWAY', 'false');
      vi.stubEnv('OPENAI_API_KEY', key);
      try {
        const response = await check();
        expect(response.status).toBe(200);
        expect(response.headers.get('Cache-Control')).toContain('no-store');
        expect(await response.json()).toEqual({
          photoChecksEnabled: enabled,
          walkthroughEnabled: enabled,
        });
        expect(mocks.supabaseFrom).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllEnvs();
      }
    }
  );

  it('reports the QA gateway for photos only, without contacting any provider', async () => {
    vi.stubEnv('MINT_QA_AI_GATEWAY', 'true');
    vi.stubEnv('MINTENANCE_QA_PREVIEW', 'true');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('VERCEL_OIDC_TOKEN', 'synthetic-only');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://pzothyoipifjwnypzcuv.supabase.co');
    vi.stubEnv('MINT_OBSERVATION_GATE_ENABLED', 'true');
    vi.stubEnv('OPENAI_API_KEY', '');
    try {
      const response = await check();
      expect(await response.json()).toEqual({photoChecksEnabled:true,walkthroughEnabled:false});
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
  });

  it('rejects an unsigned request', async () => {
    mocks.getCurrentUserFromCookies.mockResolvedValue(null);
    const response = await check();
    expect(response.status).toBe(401);
  });
});
