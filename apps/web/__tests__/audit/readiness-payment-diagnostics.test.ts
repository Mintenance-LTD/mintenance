// @vitest-environment node
// globals: true in vitest.config — do not import from 'vitest' directly (breaks in v4)

/**
 * Header-less duplicate protection for POST /api/payments/create-intent.
 *
 * Audit 2026-07-27: getIdempotencyKeyFromRequest's fallback appended
 * Date.now() + randomUUID, so two rapid double-taps WITHOUT an
 * Idempotency-Key header produced different keys and BOTH passed
 * checkIdempotency — the internal dedup only worked when the client
 * cooperated. The route now derives a deterministic fallback key from
 * (operation, userId, jobId, bidId) via
 * getDeterministicIdempotencyKeyFromRequest.
 *
 * Unlike payment-flow.test.ts, this suite does NOT mock @/lib/idempotency —
 * it exercises the real claim/complete/release logic against an atomic
 * in-memory simulation of the claim_fenced_idempotency RPC (INSERT … ON
 * CONFLICT DO NOTHING semantics), so the dedup path under test is the
 * production one.
 */

const mocks = vi.hoisted(() => ({
  getCurrentUserFromCookies: vi.fn(),
  requireCSRF: vi.fn(),
  rateLimiterCheckRateLimit: vi.fn(),
  validateRequest: vi.fn(),
  detectAnomalies: vi.fn(),
  spendCredit: vi.fn(),
  stripePaymentIntentsCreate: vi.fn(),
  stripePaymentIntentsRetrieve: vi.fn(),
  stripePaymentIntentsCancel: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/lib/auth', () => ({
  getCurrentUserFromCookies: mocks.getCurrentUserFromCookies,
  getCurrentUserFromBearerToken: vi.fn(),
}));

vi.mock('@/lib/csrf', () => ({ requireCSRF: mocks.requireCSRF }));

vi.mock('@/lib/rate-limiter', () => ({
  rateLimiter: { checkRateLimit: mocks.rateLimiterCheckRateLimit },
}));

vi.mock('@/lib/request-ip', () => ({ getClientIp: vi.fn(() => '127.0.0.1') }));

vi.mock('@/lib/admin-verification', () => ({
  verifyAdminRoleFromDatabase: vi.fn(),
}));

vi.mock('@/lib/auth/mfa-step-up', () => ({
  hasValidStepUp: vi.fn(() => true),
}));

vi.mock('@/lib/validation/validator', () => ({
  validateRequest: mocks.validateRequest,
}));

vi.mock('@/lib/validation/schemas', () => ({ paymentIntentSchema: {} }));

vi.mock('@/lib/monitoring/payment-monitor', () => ({
  PaymentMonitoringService: { detectAnomalies: mocks.detectAnomalies },
}));

vi.mock('@/lib/services/referrals/NeighbourhoodReferralService', () => ({
  NeighbourhoodReferralService: { spendCredit: mocks.spendCredit },
}));

vi.mock('@/lib/stripe', () => ({
  stripe: {
    paymentIntents: {
      create: mocks.stripePaymentIntentsCreate,
      retrieve: mocks.stripePaymentIntentsRetrieve,
      cancel: mocks.stripePaymentIntentsCancel,
    },
  },
}));

// Pass-through: preserve the call ordering of the real route without the timer
vi.mock('@/lib/utils/api-timeout', () => ({
  stripeWithTimeout: vi.fn((fn: () => Promise<unknown>) => fn()),
}));

vi.mock('@mintenance/shared', () => ({ logger: mocks.logger }));

vi.mock('@/lib/errors/api-error', () => {
  class APIError extends Error {
    constructor(
      public code: string,
      public userMessage: string,
      public statusCode: number = 500
    ) {
      super(userMessage);
      this.name = 'APIError';
    }
  }
  class ServiceUnavailableError extends APIError {
    constructor(service = 'Service') {
      super('SERVICE_UNAVAILABLE', `${service} is unavailable`, 503);
    }
  }
  const { NextResponse } = require('next/server');
  return {
    APIError,
    UnauthorizedError: class extends APIError {
      constructor(message = 'Unauthorized') {
        super('UNAUTHORIZED', message, 401);
      }
    },
    ForbiddenError: class extends APIError {
      constructor(message = 'Forbidden') {
        super('FORBIDDEN', message, 403);
      }
    },
    NotFoundError: class extends APIError {
      constructor(resource = 'Resource') {
        super('NOT_FOUND', `${resource} not found`, 404);
      }
    },
    BadRequestError: class extends APIError {
      constructor(message = 'Bad Request') {
        super('BAD_REQUEST', message, 400);
      }
    },
    ServiceUnavailableError,
    handleAPIError: vi.fn((error: unknown) => {
      const status = error instanceof APIError ? error.statusCode : 500;
      return NextResponse.json({ error: String(error) }, { status });
    }),
  };
});

vi.mock('@/lib/errors/payment-errors', () => ({
  createPaymentErrorResponse: vi.fn((error: unknown) => {
    const e = error as { statusCode?: number; userMessage?: string };
    return {
      error: e.userMessage || 'Payment error',
      code: 'payment_error',
      retryable: (e.statusCode ?? 500) >= 500,
      status: e.statusCode ?? 500,
    };
  }),
}));

// ---------------------------------------------------------------------------
// Atomic in-memory idempotency claim store (simulates the SQL RPCs).
// Map operations are synchronous inside the rpc mock, which mirrors the
// atomicity of INSERT … ON CONFLICT DO NOTHING: between two interleaved
// requests, exactly one can transition a key from absent → pending.
// ---------------------------------------------------------------------------
const claimStore = new Map<
  string,
  { status: 'pending' | 'completed'; result?: unknown }
>();

const escrowInserts: Array<Record<string, unknown>> = [];
let fundingReservation: Record<string, unknown> | null = null;

// Controls the profiles mock: the stored stripe_customer_id returned by the
// read, and a capture of any update the route writes back. Reset in beforeEach.
let profileCustomerId: string | null = null;
const profileUpdates: Array<Record<string, unknown>> = [];

const JOB = {
  id: 'job-1',
  homeowner_id: 'homeowner-user-id',
  payer_user_id: null,
  is_rental_property: false,
  title: 'Fix the boiler',
  contractor_id: 'contractor-1',
  budget: 500,
  status: 'assigned',
};
const CONTRACT = {
  id: 'contract-1',
  status: 'accepted',
  quote_id: null,
  amount: 500,
  contract_version: 1,
  cancellation_requested_at: null as string | null,
};
const ACCEPTED_BID = {
  id: 'bid-1',
  amount: 500,
  status: 'accepted',
  quote_id: null,
};

async function rpcMock(name: string, args: Record<string, unknown>) {
  // Funding SQL is exercised against PostgreSQL separately; this mock exposes
  // its response contract so these tests keep exercising real route/idempotency code.
  if (name === 'reserve_payment_funding') {
    if (!fundingReservation) {
      const credit = await mocks.spendCredit();
      fundingReservation = {
        id: 'funding-1',
        created_at: new Date().toISOString(),
        gross_minor: args.p_gross_minor,
        cash_minor: Number(args.p_gross_minor) - credit,
        credit_minor: credit,
        state: 'reserved',
      };
    }
    return { data: [fundingReservation], error: null };
  }
  if (name === 'attach_payment_funding') {
    if (!escrowInserts.length)
      escrowInserts.push({
        id: 'escrow-1',
        job_id: JOB.id,
        payer_id: JOB.payer_user_id || JOB.homeowner_id,
        payee_id: JOB.contractor_id,
        amount: Number(fundingReservation!.gross_minor) / 100,
        status: 'pending',
        payment_intent_id: args.p_payment_intent_id,
        metadata: { credit_applied_pence: fundingReservation!.credit_minor },
      });
    return { data: [escrowInserts[0]], error: null };
  }
  const key = args.p_idempotency_key as string;
  if (name === 'claim_fenced_idempotency') {
    const existing = claimStore.get(key);
    if (!existing) {
      claimStore.set(key, { status: 'pending' });
      return {
        data: [
          {
            claimed: true,
            claim_token: 'fenced-test-token',
            is_duplicate: false,
            is_pending: false,
            cached_result: null,
            cached_created_at: null,
          },
        ],
        error: null,
      };
    }
    if (existing.status === 'completed') {
      return {
        data: [
          {
            claimed: false,
            is_duplicate: true,
            is_pending: false,
            cached_result: existing.result,
            cached_created_at: new Date().toISOString(),
          },
        ],
        error: null,
      };
    }
    return {
      data: [
        {
          claimed: false,
          is_duplicate: false,
          is_pending: true,
          cached_result: null,
          cached_created_at: null,
        },
      ],
      error: null,
    };
  }
  if (name === 'complete_fenced_idempotency') {
    claimStore.set(key, { status: 'completed', result: args.p_result });
    return { data: true, error: null };
  }
  if (name === 'release_fenced_idempotency') {
    claimStore.delete(key);
    return { data: null, error: null };
  }
  return { data: null, error: { message: `unexpected rpc ${name}` } };
}

/**
 * Fully-chainable thenable query builder. Every filter method returns the
 * builder; awaiting it resolves `{ data: [], count: 0, error: null }` unless
 * .single() was used (then `{ data: null, error: null }`). This satisfies
 * BOTH the route's escrow queries AND the real PaymentMonitoringService's
 * history/velocity queries (empty history ⇒ zero anomalies), which matters
 * because vitest's dynamic-import interception is racy under concurrency —
 * one of the two concurrent requests can receive the REAL monitor module.
 * With empty-history data the real module is as benign as the mock, so the
 * suite still isolates the idempotency layer either way.
 */
function chainBuilder(overrides?: {
  singleData?: unknown;
  listData?: () => unknown;
  onInsert?: (row: Record<string, unknown>) => { data: unknown; error: null };
  onUpdate?: (row: Record<string, unknown>) => void;
}) {
  const state = { usedSingle: false };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const self: any = {};
  const filterMethods = [
    'select',
    'eq',
    'neq',
    'in',
    'gte',
    'gt',
    'lte',
    'lt',
    'order',
    'limit',
    'not',
    'is',
    'or',
    'filter',
    'range',
  ];
  for (const m of filterMethods) self[m] = () => self;
  // .update({...}).eq(...) is awaited (no .single()); resolves like a filter
  // chain. Used by the create-intent stale-customer self-heal.
  self.update = (row: Record<string, unknown>) => {
    overrides?.onUpdate?.(row);
    return self;
  };
  self.single = () => {
    state.usedSingle = true;
    return self;
  };
  self.maybeSingle = self.single;
  self.then = (
    resolve: (v: unknown) => unknown,
    _reject?: (e: unknown) => unknown
  ) =>
    Promise.resolve(
      state.usedSingle
        ? { data: overrides?.singleData ?? null, error: null }
        : { data: overrides?.listData?.() ?? [], count: 0, error: null }
    ).then(resolve);
  self.insert = (row: Record<string, unknown>) => {
    if (overrides?.onInsert) {
      const result = overrides.onInsert(row);
      return {
        select: () => ({ single: async () => result }),
        then: (resolve: (v: unknown) => unknown) =>
          Promise.resolve({ data: null, error: null }).then(resolve),
      };
    }
    return {
      select: () => ({
        single: async () => ({ data: null, error: null }),
      }),
      then: (resolve: (v: unknown) => unknown) =>
        Promise.resolve({ data: null, error: null }).then(resolve),
    };
  };
  return self;
}

function fromMock(tableName: string) {
  switch (tableName) {
    case 'jobs':
      return chainBuilder({ singleData: JOB });
    case 'contracts':
      return chainBuilder({ singleData: CONTRACT });
    case 'bids':
      return chainBuilder({ singleData: ACCEPTED_BID });
    case 'escrow_transactions':
      // .single() lookups (existing-escrow-for-intent) resolve null; the
      // blocking-status .in() list resolves empty — deliberately, so the
      // escrow-state guard (defense in depth) can't mask a broken dedup.
      return chainBuilder({
        listData: () => escrowInserts,
        onInsert: (row) => {
          escrowInserts.push(row);
          return {
            data: { id: `escrow-${escrowInserts.length}`, ...row },
            error: null,
          };
        },
      });
    case 'profiles':
      return chainBuilder({
        singleData: { stripe_customer_id: profileCustomerId },
        onUpdate: (row) => profileUpdates.push(row),
      });
    case 'payment_attempts':
    case 'user_devices':
    case 'payment_security_events':
      return chainBuilder();
    default:
      throw new Error(`Unexpected table in test: ${tableName}`);
  }
}

vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    from: (table: string) => fromMock(table),
    rpc: async (name: string, args: Record<string, unknown>) =>
      rpcMock(name, args),
  },
}));

// ---------------------------------------------------------------------------

import { NextRequest } from 'next/server';
import { POST } from '@/app/api/payments/create-intent/route';
import { getDeterministicIdempotencyKeyFromRequest } from '@/lib/idempotency';

function makeHeaderlessRequest(): NextRequest {
  // NO Idempotency-Key header — the scenario under test.
  return new NextRequest(
    new URL('/api/payments/create-intent', 'http://localhost:3000'),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-forwarded-for': '127.0.0.1',
        'x-csrf-token': 'test-csrf-token',
      },
      body: JSON.stringify({
        amount: 500,
        currency: 'gbp',
        jobId: JOB.id,
        contractorId: JOB.contractor_id,
      }),
    }
  );
}

const callRoute = (request: NextRequest) =>
  POST(request, { params: Promise.resolve({}) });

describe('create-intent header-less duplicate protection', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    claimStore.clear();
    escrowInserts.length = 0;
    fundingReservation = null;
    Object.assign(CONTRACT, {
      amount: 500,
      contract_version: 1,
      cancellation_requested_at: null,
    });
    profileCustomerId = null;
    profileUpdates.length = 0;

    // Warm the route's dynamic imports so the mocked modules are already in
    // the module cache. Two CONCURRENT first-time dynamic imports of a
    // vi.mock'd module race in vitest — the loser can receive the REAL
    // module (observed: real PaymentMonitoringService 403-blocking request
    // B while request A got the mock).
    await import('@/lib/monitoring/payment-monitor');
    await import('@/lib/services/referrals/NeighbourhoodReferralService');
    await import('@/lib/errors/payment-errors');

    mocks.getCurrentUserFromCookies.mockResolvedValue({
      id: 'homeowner-user-id',
      email: 'homeowner@test.com',
      role: 'homeowner',
      first_name: 'Test',
      last_name: 'Homeowner',
    });
    mocks.requireCSRF.mockResolvedValue(undefined);
    mocks.rateLimiterCheckRateLimit.mockResolvedValue({
      allowed: true,
      remaining: 19,
      resetTime: Date.now() + 60_000,
      retryAfter: 0,
    });
    mocks.validateRequest.mockResolvedValue({
      data: {
        amount: 500,
        currency: 'gbp',
        jobId: JOB.id,
        contractorId: JOB.contractor_id,
        metadata: undefined,
      },
    });
    mocks.detectAnomalies.mockResolvedValue({
      isAnomalous: false,
      riskScore: 0.1,
      reasons: [],
      blockedReasons: [],
    });
    mocks.spendCredit.mockResolvedValue(0);
    // Slow Stripe down slightly so the second concurrent request reaches the
    // idempotency claim while the first is still mid-flight — the exact race
    // the deterministic key must win.
    mocks.stripePaymentIntentsCreate.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 25));
      return {
        id: 'pi_test_1',
        client_secret: 'pi_test_1_secret',
      };
    });
  });

  it.each([
    { amount: 499.99 },
    { amount: 510 },
    { cancellation_requested_at: '2026-11-06T10:00:00Z' },
  ])(
    'rejects a changed agreement before spending credit or creating a charge %j',
    async (override) => {
      Object.assign(CONTRACT, override);
      expect((await callRoute(makeHeaderlessRequest())).status).toBe(400);
      expect(mocks.stripePaymentIntentsCreate).not.toHaveBeenCalled();
      expect(mocks.spendCredit).not.toHaveBeenCalled();
    }
  );

  it.each([
    {
      amount: 499,
    },
    {
      amount: 500,
      agreement: {
        schemaVersion: 1,
        contractId: CONTRACT.id,
        contractVersion: 2,
        bidId: ACCEPTED_BID.id,
        grossMinor: 50000,
        currency: 'gbp',
      },
    },
  ])(
    'requires renewed consent for stale checkout details %j',
    async (override) => {
      mocks.validateRequest.mockResolvedValueOnce({
        data: {
          currency: 'gbp',
          jobId: JOB.id,
          contractorId: JOB.contractor_id,
          ...override,
        },
      });
      expect((await callRoute(makeHeaderlessRequest())).status).toBe(400);
      expect(mocks.stripePaymentIntentsCreate).not.toHaveBeenCalled();
      expect(mocks.spendCredit).not.toHaveBeenCalled();
    }
  );

  it('resumes the same pending payment after its escrow insert is visible', async () => {
    const first = await callRoute(makeHeaderlessRequest());
    expect(first.status).toBe(200);
    const created = mocks.stripePaymentIntentsCreate.mock.calls[0][0];
    mocks.stripePaymentIntentsRetrieve.mockResolvedValue({
      id: 'pi_test_1',
      client_secret: 'pi_test_1_secret',
      status: 'requires_payment_method',
      amount: created.amount,
      currency: created.currency,
      metadata: created.metadata,
    });
    const second = await callRoute(makeHeaderlessRequest());
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({
      clientSecret: 'pi_test_1_secret',
      paymentIntentId: 'pi_test_1',
    });
    expect(mocks.stripePaymentIntentsCreate).toHaveBeenCalledTimes(1);
  });
  it.each([
    { currency: 'usd' },
    { amount: 1 },
    { status: 'processing' },
    { status: 'succeeded' },
    { status: 'canceled' },
    { client_secret: null },
    { metadata: { payerId: 'other-payer' } },
    { metadata: { contractorId: 'other-contractor' } },
    { metadata: { jobId: 'other-job' } },
    { metadata: { bidId: 'other-bid' } },
    { metadata: { contractId: 'other-agreement' } },
    { metadata: { contractVersion: '2' } },
    { metadata: { creditAppliedPence: '-1' } },
  ])(
    'does not resume mismatched or non-resumable payment %j',
    async (override) => {
      expect((await callRoute(makeHeaderlessRequest())).status).toBe(200);
      const created = mocks.stripePaymentIntentsCreate.mock.calls[0][0];
      mocks.stripePaymentIntentsRetrieve.mockResolvedValue({
        id: 'pi_test_1',
        client_secret: 'pi_test_1_secret',
        status: 'requires_payment_method',
        amount: created.amount,
        currency: created.currency,
        ...override,
        metadata: { ...created.metadata, ...override.metadata },
      });
      const response = await callRoute(makeHeaderlessRequest());
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(await response.json()).not.toHaveProperty('clientSecret');
      expect(mocks.stripePaymentIntentsCreate).toHaveBeenCalledTimes(1);
      expect(mocks.spendCredit).toHaveBeenCalledTimes(1);
    }
  );

  it('fails closed when retrieving a pending payment fails', async () => {
    expect((await callRoute(makeHeaderlessRequest())).status).toBe(200);
    mocks.stripePaymentIntentsRetrieve.mockRejectedValue(
      new Error('synthetic provider unavailable')
    );
    const response = await callRoute(makeHeaderlessRequest());
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(await response.json()).not.toHaveProperty('clientSecret');
    expect(mocks.stripePaymentIntentsCreate).toHaveBeenCalledTimes(1);
    expect(mocks.spendCredit).toHaveBeenCalledTimes(1);
  });

  it('supplied keys are isolated across users and resources', () => {
    const r = makeHeaderlessRequest();
    r.headers.set('Idempotency-Key', 'shared-client-key');
    expect(
      getDeterministicIdempotencyKeyFromRequest(
        r,
        'create_payment_intent',
        'user-a',
        'job-a'
      )
    ).not.toBe(
      getDeterministicIdempotencyKeyFromRequest(
        r,
        'create_payment_intent',
        'user-b',
        'job-b'
      )
    );
  });
  it('does not return an unscoped cached payment secret', async () => {
    claimStore.set('shared-client-key', {
      status: 'completed',
      result: {
        clientSecret: 'synthetic_other_payer_secret',
        paymentIntentId: 'pi_other',
      },
    });
    const r = makeHeaderlessRequest();
    r.headers.set('Idempotency-Key', 'shared-client-key');
    const response = await callRoute(r);
    expect(response.status).toBe(200);
    expect(await response.json()).not.toMatchObject({
      clientSecret: 'synthetic_other_payer_secret',
    });
    expect(mocks.stripePaymentIntentsCreate).toHaveBeenCalledTimes(1);
  });
  it('keeps the 500 GBP contractor principal when 50 GBP credit reduces card funding to 450', async () => {
    mocks.spendCredit.mockResolvedValue(5000);
    const response = await callRoute(makeHeaderlessRequest());
    expect(response.status).toBe(200);
    expect(escrowInserts[0]).toMatchObject({
      amount: 500,
      metadata: { credit_applied_pence: 5000 },
    });
    expect(mocks.stripePaymentIntentsCreate.mock.calls[0][0].amount).toBe(
      45000
    );
  });
});
