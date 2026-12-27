// @vitest-environment node
/**
 * Tests for POST /api/jobs/[id]/review and GET /api/jobs/[id]/review
 * Route: apps/web/app/api/jobs/[id]/review/route.ts
 *
 * Covers: authentication, role restriction (homeowner/contractor only),
 * validation (rating range, comment length), job status must be completed,
 * only participants can review, duplicate review prevention, success path.
 */
import { NextRequest } from 'next/server';

// ---------------------------------------------------------------------------
// Hoisted mocks
// ---------------------------------------------------------------------------
const mocks = vi.hoisted(() => ({
  getCurrentUserFromCookies: vi.fn(),
  getCurrentUserFromBearerToken: vi.fn(),
  createRequestScopedClient: vi.fn(),
  supabaseFrom: vi.fn(),
  requireCSRF: vi.fn(),
  rateLimiterCheckRateLimit: vi.fn(),
  enqueueScheduled: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------
vi.mock('@/lib/auth', () => ({
  getCurrentUserFromCookies: mocks.getCurrentUserFromCookies,
  getCurrentUserFromBearerToken: mocks.getCurrentUserFromBearerToken,
}));

vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    from: (...args: unknown[]) => mocks.supabaseFrom(...args),
  },
  createRequestScopedClient: mocks.createRequestScopedClient,
}));

vi.mock('@/lib/csrf', () => ({ requireCSRF: mocks.requireCSRF }));
vi.mock('@/lib/rate-limiter', () => ({
  rateLimiter: { checkRateLimit: mocks.rateLimiterCheckRateLimit },
}));

vi.mock('@mintenance/shared', () => ({
  logger: mocks.logger,
  BUSINESS_RULES: {},
  RATE_LIMITS: {},
  TIME_MS: { MINUTE: 60000, HOUR: 3600000 },
}));
vi.mock('@/lib/logger', () => ({ logger: mocks.logger }));

vi.mock('@/lib/services/notifications/NotificationService', () => ({
  NotificationService: {
    enqueueScheduled: mocks.enqueueScheduled,
  },
}));

vi.mock('@/lib/errors/api-error', async () => {
  class APIError extends Error {
    constructor(
      public code: string,
      public userMessage: string,
      public statusCode: number = 500,
      public details?: unknown
    ) {
      super(userMessage);
      this.name = 'APIError';
    }
    toResponse() {
      return {
        error: { code: this.code, message: this.userMessage },
        timestamp: new Date().toISOString(),
      };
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
    constructor(m = 'Bad Request', d?: unknown) {
      super('BAD_REQUEST', m, 400, d);
    }
  }
  return {
    APIError,
    UnauthorizedError,
    ForbiddenError,
    NotFoundError,
    BadRequestError,
    handleAPIError: vi.fn((error: unknown) => {
      if (error instanceof APIError) {
        const { NextResponse } = require('next/server');
        return NextResponse.json(error.toResponse(), {
          status: error.statusCode,
        });
      }
      const { NextResponse } = require('next/server');
      return NextResponse.json(
        {
          error: {
            code: 'INTERNAL_SERVER_ERROR',
            message: 'An unexpected error occurred',
          },
        },
        { status: 500 }
      );
    }),
  };
});

vi.mock('@/lib/cors', () => ({ getCorsHeaders: vi.fn(() => ({})) }));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function createPostRequest(
  url: string,
  body: Record<string, unknown>
): NextRequest {
  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-forwarded-for': '127.0.0.1',
      'x-csrf-token': 'test-csrf-token',
    },
    body: JSON.stringify(body),
  });
}

function createGetRequest(url: string): NextRequest {
  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    method: 'GET',
    headers: { 'x-forwarded-for': '127.0.0.1' },
  });
}

function segmentData(id: string) {
  return { params: Promise.resolve({ id }) };
}

function setupDefaultMocks() {
  mocks.createRequestScopedClient.mockReturnValue(null);
  mocks.getCurrentUserFromCookies.mockResolvedValue({
    id: 'homeowner-1',
    email: 'homeowner@test.com',
    role: 'homeowner',
    first_name: 'Test',
    last_name: 'Homeowner',
  });
  mocks.requireCSRF.mockResolvedValue(undefined);
  mocks.rateLimiterCheckRateLimit.mockResolvedValue({
    allowed: true,
    remaining: 19,
    resetTime: Date.now() + 60000,
    retryAfter: 0,
  });
  mocks.enqueueScheduled.mockResolvedValue(undefined);
}

const completedJob = {
  id: 'job-1',
  homeowner_id: 'homeowner-1',
  contractor_id: 'contractor-1',
  status: 'completed',
  title: 'Fix leaking tap',
};

// Helper to set up supabase mocks per table for POST review flow
function setupReviewMocks(
  overrides: {
    jobData?: unknown;
    jobError?: unknown;
    existingReview?: unknown;
    reviewReads?: Array<{ data: unknown; error: unknown }>;
    insertReturn?: { data: unknown; error: unknown };
    fiveStarCount?: number;
  } = {}
) {
  const jobResult = {
    data: overrides.jobData ?? completedJob,
    error: overrides.jobError ?? null,
  };
  const existingReviewResult = {
    data: overrides.existingReview ?? null,
    error: null,
  };
  const insertReturn = overrides.insertReturn ?? {
    data: { id: 'review-1' },
    error: null,
  };

  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === 'jobs') {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue(jobResult),
          }),
        }),
      };
    }
    if (table === 'reviews') {
      // The route calls reviews table multiple times:
      // 1. Check duplicate: .select('id').eq('job_id').eq('reviewer_id').limit(1).single()
      // 2. Insert: .insert(...).select('id').single()
      // 3. (Optional) Count 5-star: .select('id', { count: 'exact', head: true }).eq().eq()
      return {
        select: vi
          .fn()
          .mockImplementation((_cols: string, opts?: { count?: string }) => {
            if (opts?.count === 'exact') {
              // 5-star count query
              return {
                eq: vi.fn().mockReturnValue({
                  eq: vi.fn().mockResolvedValue({
                    count: overrides.fiveStarCount ?? 3,
                    error: null,
                  }),
                }),
              };
            }
            // Duplicate check
            return {
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    single: vi
                      .fn()
                      .mockImplementation(
                        async () =>
                          overrides.reviewReads?.shift() ?? existingReviewResult
                      ),
                  }),
                }),
              }),
            };
          }),
        insert: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue(insertReturn),
          }),
        }),
      };
    }
    return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis() };
  });
}

// ---------------------------------------------------------------------------
// Tests: POST /api/jobs/[id]/review
// ---------------------------------------------------------------------------
describe('POST /api/jobs/[id]/review', () => {
  let POST: typeof import('@/app/api/jobs/[id]/review/route').POST;

  beforeEach(async () => {
    setupDefaultMocks();
    const mod = await import('@/app/api/jobs/[id]/review/route');
    POST = mod.POST;
  });

  // ---- Authentication ----
  it('should return 401 when user is not authenticated', async () => {
    mocks.getCurrentUserFromCookies.mockResolvedValue(null);

    const req = createPostRequest(
      'http://localhost:3000/api/jobs/job-1/review',
      {
        rating: 5,
        comment: 'Great work done by the contractor!',
      }
    );
    const res = await POST(req, segmentData('job-1'));
    expect(res.status).toBe(401);
  });

  // ---- Role restriction ----
  it('should return 403 when user is admin (not homeowner/contractor)', async () => {
    mocks.getCurrentUserFromCookies.mockResolvedValue({
      id: 'admin-1',
      email: 'admin@test.com',
      role: 'admin',
      first_name: 'Admin',
      last_name: 'User',
    });

    const req = createPostRequest(
      'http://localhost:3000/api/jobs/job-1/review',
      {
        rating: 5,
        comment: 'Great work done by the contractor!',
      }
    );
    const res = await POST(req, segmentData('job-1'));
    expect(res.status).toBe(403);
  });

  // ---- Validation: rating ----
  it('should return 400 when rating is missing', async () => {
    setupReviewMocks();

    const req = createPostRequest(
      'http://localhost:3000/api/jobs/job-1/review',
      {
        comment: 'Great work done by the contractor!',
      }
    );
    const res = await POST(req, segmentData('job-1'));
    expect(res.status).toBe(400);

    // Route schema is `rating: z.coerce.number().int().min(1).max(5)` with no
    // custom message; a missing rating coerces undefined -> NaN, so Zod's
    // default "Expected number, received nan" is surfaced as the 400 message.
    const body = await res.json();
    expect(body.error.message).toMatch(/expected number/i);
  });

  it('should return 400 when rating is out of range', async () => {
    setupReviewMocks();

    const req = createPostRequest(
      'http://localhost:3000/api/jobs/job-1/review',
      {
        rating: 6,
        comment: 'Great work done by the contractor!',
      }
    );
    const res = await POST(req, segmentData('job-1'));
    expect(res.status).toBe(400);
  });

  // ---- Validation: comment ----
  it('should return 400 when comment is too short', async () => {
    setupReviewMocks();

    const req = createPostRequest(
      'http://localhost:3000/api/jobs/job-1/review',
      {
        rating: 4,
        comment: 'Too short',
      }
    );
    const res = await POST(req, segmentData('job-1'));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.message).toContain('at least 20 characters');
  });

  // ---- Job not found ----
  it('should return 404 when job does not exist', async () => {
    setupReviewMocks({ jobData: null, jobError: { message: 'not found' } });

    const req = createPostRequest(
      'http://localhost:3000/api/jobs/bad-id/review',
      {
        rating: 5,
        comment: 'This is a long enough review comment for testing.',
      }
    );
    const res = await POST(req, segmentData('bad-id'));
    expect(res.status).toBe(404);
  });

  // ---- Job not completed ----
  it('should return 400 when job is not completed', async () => {
    setupReviewMocks({ jobData: { ...completedJob, status: 'in_progress' } });

    const req = createPostRequest(
      'http://localhost:3000/api/jobs/job-1/review',
      {
        rating: 5,
        comment: 'This is a long enough review comment for testing.',
      }
    );
    const res = await POST(req, segmentData('job-1'));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.message).toContain('completed');
  });

  // ---- Only participants can review ----
  it('should return 403 when user is not a participant in the job', async () => {
    mocks.getCurrentUserFromCookies.mockResolvedValue({
      id: 'random-homeowner',
      email: 'rando@test.com',
      role: 'homeowner',
      first_name: 'Random',
      last_name: 'Person',
    });
    setupReviewMocks();

    const req = createPostRequest(
      'http://localhost:3000/api/jobs/job-1/review',
      {
        rating: 5,
        comment: 'This is a long enough review comment for testing.',
      }
    );
    const res = await POST(req, segmentData('job-1'));
    expect(res.status).toBe(403);

    const body = await res.json();
    expect(body.error.message).toContain('participants');
  });

  it.each([false, true])(
    'recovers an identical persisted review without repeating notifications (race %s)',
    async (race) => {
      const comment = 'This is a long enough review comment for testing.';
      const stored = {
        id: 'persisted-review',
        reviewee_id: 'contractor-1',
        rating: 5,
        comment,
        would_recommend: true,
      };
      setupReviewMocks({
        existingReview: race ? undefined : stored,
        reviewReads: race
          ? [
              { data: null, error: null },
              { data: stored, error: null },
            ]
          : undefined,
        insertReturn: race
          ? { data: null, error: { code: '23505', message: 'duplicate' } }
          : undefined,
      });
      mocks.enqueueScheduled.mockClear();
      const res = await POST(
        createPostRequest('/api/jobs/job-1/review', {
          rating: 5,
          comment,
          wouldRecommend: true,
        }),
        segmentData('job-1')
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        success: true,
        reviewId: 'persisted-review',
      });
      expect(mocks.enqueueScheduled).not.toHaveBeenCalled();
    }
  );

  it('does not accept changed review content as a successful replay', async () => {
    setupReviewMocks({
      existingReview: {
        id: 'persisted-review',
        reviewee_id: 'contractor-1',
        rating: 5,
        comment: 'A different persisted review comment.',
        would_recommend: true,
      },
    });
    const res = await POST(
      createPostRequest('/api/jobs/job-1/review', {
        rating: 5,
        comment: 'This is a long enough review comment for testing.',
        wouldRecommend: true,
      }),
      segmentData('job-1')
    );
    expect(res.status).toBe(400);
  });

  // ---- Duplicate review ----
  it('should return 400 when user has already reviewed this job', async () => {
    setupReviewMocks({ existingReview: { id: 'existing-review-1' } });

    const req = createPostRequest(
      'http://localhost:3000/api/jobs/job-1/review',
      {
        rating: 5,
        comment: 'This is a long enough review comment for testing.',
      }
    );
    const res = await POST(req, segmentData('job-1'));
    expect(res.status).toBe(400);

    const body = await res.json();
    expect(body.error.message).toContain('already reviewed');
  });

  it('uses the authenticated mobile client for reads and the checked server for writes', async () => {
    setupReviewMocks();
    mocks.getCurrentUserFromBearerToken.mockResolvedValue({
      id: 'homeowner-1',
      role: 'homeowner',
    });
    const from = mocks.supabaseFrom.getMockImplementation()!;
    const insert = from('reviews').insert;
    const readOnly = vi.fn((table: string) => ({
      select: from(table).select,
    }));
    mocks.createRequestScopedClient.mockReturnValue({ from: readOnly });
    mocks.supabaseFrom.mockImplementation((table: string) => {
      expect(table).toBe('reviews');
      return { insert, select: from(table).select };
    });
    const comment = 'Great attention to detail and helpful advice.';
    const request = createPostRequest('/api/jobs/job-1/review', {
      rating: 5,
      comment: '  ' + comment + ' ',
      wouldRecommend: false,
    });
    request.headers.set('Authorization', 'Bearer test-token');
    const response = await POST(request, segmentData('job-1'));
    expect(response.status).toBe(200);
    expect(mocks.getCurrentUserFromBearerToken).toHaveBeenCalledWith(request);
    expect(readOnly).toHaveBeenCalledWith('jobs');
    expect(readOnly).toHaveBeenCalledWith('reviews');
    expect(insert).toHaveBeenCalledWith({
      job_id: 'job-1',
      reviewer_id: 'homeowner-1',
      reviewee_id: 'contractor-1',
      comment,
      rating: 5,
      would_recommend: false,
    });
  });

  it('respects the database block on replacing moderated reviews', async () => {
    setupReviewMocks({
      insertReturn: {
        data: null,
        error: {
          code: '23514',
          message:
            'The original review is under moderation. Appeal through support.',
        },
      },
    });
    mocks.enqueueScheduled.mockClear();
    const response = await POST(
      createPostRequest('/api/jobs/job-1/review', {
        rating: 4,
        comment: 'This replacement is blocked by moderation.',
      }),
      segmentData('job-1')
    );
    expect(response.status).toBe(403);
    expect((await response.json()).error.message).toContain('Contact support');
    expect(mocks.enqueueScheduled).not.toHaveBeenCalled();
  });

  it.each([null, 'homeowner-1'])(
    'does not insert or send a notification for an invalid review recipient %s',
    async (contractor_id) => {
      setupReviewMocks({ jobData: { ...completedJob, contractor_id } });
      mocks.enqueueScheduled.mockClear();
      const response = await POST(
        createPostRequest('/api/jobs/job-1/review', {
          rating: 5,
          comment: 'A sufficiently long review for an invalid recipient.',
        }),
        segmentData('job-1')
      );
      expect(response.status).toBe(400);
      expect(mocks.enqueueScheduled).not.toHaveBeenCalled();
    }
  );

  it('validates the trimmed review before any database mutation', async () => {
    setupReviewMocks();
    const response = await POST(
      createPostRequest('/api/jobs/job-1/review', {
        rating: 4,
        comment: 'Very good' + ' '.repeat(24),
      }),
      segmentData('job-1')
    );
    expect(response.status).toBe(400);
  });

  it('should successfully create a review from homeowner', async () => {
    setupReviewMocks();

    const req = createPostRequest(
      'http://localhost:3000/api/jobs/job-1/review',
      {
        rating: 5,
        comment: 'Excellent work done by the contractor, very thorough!',
      }
    );
    const res = await POST(req, segmentData('job-1'));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.reviewId).toBe('review-1');
    expect(mocks.enqueueScheduled).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'review-1',
        scheduledFor: expect.any(Date),
        type: 'review',
      })
    );
    expect(body.message).toContain('submitted successfully');
  });

  // ---- Success: contractor reviews homeowner ----
  it('should successfully create a review from contractor', async () => {
    mocks.getCurrentUserFromCookies.mockResolvedValue({
      id: 'contractor-1',
      email: 'contractor@test.com',
      role: 'contractor',
      first_name: 'Test',
      last_name: 'Contractor',
    });
    setupReviewMocks();

    const req = createPostRequest(
      'http://localhost:3000/api/jobs/job-1/review',
      {
        rating: 4,
        comment: 'Great homeowner, very communicative throughout!',
      }
    );
    const res = await POST(req, segmentData('job-1'));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Tests: GET /api/jobs/[id]/review
// ---------------------------------------------------------------------------
describe('GET /api/jobs/[id]/review', () => {
  let GET: typeof import('@/app/api/jobs/[id]/review/route').GET;

  beforeEach(async () => {
    setupDefaultMocks();
    const mod = await import('@/app/api/jobs/[id]/review/route');
    GET = mod.GET;
  });

  it('should return 401 when user is not authenticated', async () => {
    mocks.getCurrentUserFromCookies.mockResolvedValue(null);

    const req = createGetRequest('http://localhost:3000/api/jobs/job-1/review');
    const res = await GET(req, segmentData('job-1'));
    expect(res.status).toBe(401);
  });

  it('should return reviews for the authenticated user', async () => {
    mocks.supabaseFrom.mockImplementation((table: string) => {
      if (table === 'reviews') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({
                data: [
                  {
                    id: 'r-1',
                    rating: 5,
                    comment: 'Great!',
                    created_at: '2026-01-01T00:00:00Z',
                  },
                ],
                error: null,
              }),
            }),
          }),
        };
      }
      return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis() };
    });

    const req = createGetRequest('http://localhost:3000/api/jobs/job-1/review');
    const res = await GET(req, segmentData('job-1'));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.reviews).toHaveLength(1);
    expect(body.reviews[0].rating).toBe(5);
  });

  it('should return empty reviews when none exist', async () => {
    mocks.supabaseFrom.mockImplementation((table: string) => {
      if (table === 'reviews') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        };
      }
      return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis() };
    });

    const req = createGetRequest('http://localhost:3000/api/jobs/job-1/review');
    const res = await GET(req, segmentData('job-1'));
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.reviews).toEqual([]);
  });
});
