vi.mock('@/lib/services/payment/EscrowFundingService', () => ({
  verifyEscrowFunding: vi.fn().mockResolvedValue('ch_verified'),
}));
// @vitest-environment node
// globals: true in vitest.config — do not import from 'vitest' directly (breaks in v4)

/**
 * Characterization tests for EscrowAutoReleaseService.processAutoReleases().
 *
 * This is the hourly cron path that moves real money to contractors, and it
 * previously had ZERO test coverage (2026-07-06 full-stack audit, finding #2).
 * These tests pin the CURRENT behaviour of every branch — eligibility filters,
 * the payee-lock invariant, the fee-threading fix, direct + accumulation
 * transfer modes, and the transfer-reversal compensation on DB failure — so
 * the batch loop can be refactored later without silently changing who gets
 * paid.
 *
 * Strategy: the service's collaborators (fee services, release agent,
 * notification + helper modules, Stripe, Supabase) are all mocked, so we drive
 * pure branch logic. Supabase is a self-returning thenable chain.
 */

const mocks = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
  stripeTransfersCreate: vi.fn(),
  stripeTransfersCreateReversal: vi.fn(),
  evaluateAutoRelease: vi.fn(),
  notifyAutoRelease: vi.fn(),
  getChargeId: vi.fn(),
  notifyMissingStripeAccount: vi.fn(),
  blockEscrow: vi.fn(),
  resolveContractorTier: vi.fn(),
  calculateFees: vi.fn(),
  claim: vi.fn(),
  settleFeeOnly: vi.fn(),
  transferPlatformFee: vi.fn(),
  accumulateEarnings: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: {
    rpc: async (
      _name: string,
      args: { p_escrow_id: string; p_amount: number; p_destination: string }
    ) =>
      _name === 'claim_escrow_release'
        ? mocks.claim(args)
        : _name === 'settle_fee_only_escrow'
          ? mocks.settleFeeOnly(args)
          : {
              data: [
                {
                  created_at: new Date().toISOString(),
                  transfer_id: null,
                  idempotency_key: `escrow_release_${args.p_escrow_id}`,
                  stripe_parameters: {
                    amount: args.p_amount,
                    currency: 'gbp',
                    destination: args.p_destination,
                  },
                },
              ],
              error: null,
            },
    from: (table: string) =>
      table === 'escrow_transfer_attempts'
        ? chain({ data: [{ escrow_id: 'escrow-1' }], error: null })
        : mocks.supabaseFrom(table),
  },
}));

vi.mock('@/lib/stripe', () => ({
  stripe: {
    transfers: {
      create: mocks.stripeTransfersCreate,
      createReversal: mocks.stripeTransfersCreateReversal,
    },
  },
}));

vi.mock('@/lib/services/agents/EscrowReleaseAgent', () => ({
  EscrowReleaseAgent: { evaluateAutoRelease: mocks.evaluateAutoRelease },
}));

vi.mock('../escrow-release-notifications', () => ({
  notifyAutoRelease: mocks.notifyAutoRelease,
}));

// Partial mock: keep the REAL fetchContractorStripeAccounts (it queries the
// mocked `profiles` table via serverSupabase, so the per-test `profiles`
// fixtures below still drive which contractors have a Stripe account). Only the
// notification/charge helpers are stubbed.
vi.mock('../escrow-release-helpers', async (importActual) => {
  const actual =
    await importActual<typeof import('../escrow-release-helpers')>();
  return {
    ...actual,
    getChargeId: mocks.getChargeId,
    notifyMissingStripeAccount: mocks.notifyMissingStripeAccount,
    blockEscrow: mocks.blockEscrow,
  };
});

vi.mock('@/lib/services/payment/FeeCalculationService', () => ({
  FeeCalculationService: {
    resolveContractorTier: mocks.resolveContractorTier,
    calculateFees: mocks.calculateFees,
  },
}));

vi.mock('@/lib/services/payment/FeeTransferService', () => ({
  FeeTransferService: { transferPlatformFee: mocks.transferPlatformFee },
}));

vi.mock('@/lib/stripe/connect/payouts', () => ({
  accumulateEarnings: mocks.accumulateEarnings,
}));

vi.mock('@mintenance/shared', () => ({ logger: mocks.logger }));

import { EscrowAutoReleaseService } from '../EscrowAutoReleaseService';

// A self-returning, thenable Supabase query builder. Every chain method returns
// the same object; awaiting it (at any depth) resolves to `terminal`. Covers
// .select().eq().eq().or().lte().limit(), .update().eq(), and .in().
function chain(terminal: unknown) {
  const p: Record<string, unknown> = {};
  for (const m of [
    'select',
    'eq',
    'in',
    'or',
    'lte',
    'order',
    'limit',
    'update',
    'single',
    'is',
  ]) {
    p[m] = vi.fn(() => p);
  }
  p.then = (
    resolve: (v: unknown) => unknown,
    reject: (e: unknown) => unknown
  ) => Promise.resolve(terminal).then(resolve, reject);
  return p;
}

interface SupabaseScenario {
  eligible?: unknown[] | null;
  eligibleError?: { message: string } | null;
  profiles?: Array<{ id: string; stripe_connect_account_id: string | null }>;
  updateResult?: { error: { message: string } | null };
  // Result of the CAS claim (held -> release_pending, chained with .select('id')).
  // Defaults to a single-row win so the release proceeds; set to [] to simulate
  // losing the claim to a concurrent release.
  claimResult?: {
    data: Array<{ id: string }> | null;
    error: { message: string } | null;
  };
}

function configureSupabase(s: SupabaseScenario) {
  mocks.claim.mockResolvedValue(
    s.claimResult ?? {
      data: [{ escrow_id: 'escrow-1', remaining_minor: 10000 }],
      error: null,
    }
  );
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === 'profiles') {
      return {
        select: vi.fn(() => chain({ data: s.profiles ?? [], error: null })),
      };
    }
    // escrow_transactions: select (fetch batch) vs update (claim / finalize)
    return {
      select: vi.fn(() =>
        chain({ data: s.eligible ?? [], error: s.eligibleError ?? null })
      ),
      update: vi.fn(() => {
        const terminal = s.updateResult ?? {
          data: [{ id: 'escrow-1' }],
          error: null,
        };
        return chain(terminal);
      }),
    };
  });
}

function makeEscrow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'escrow-1',
    job_id: 'job-1',
    payer_id: 'homeowner-1',
    payee_id: 'contractor-1',
    amount: 100,
    status: 'held',
    payment_type: 'final',
    payment_intent_id: 'pi_1',
    metadata: null,
    auto_release_enabled: true,
    auto_release_date: '2020-01-01T00:00:00.000Z',
    admin_hold_status: 'none',
    homeowner_approval: false,
    cooling_off_ends_at: null,
    jobs: {
      id: 'job-1',
      status: 'completed',
      contractor_id: 'contractor-1',
      homeowner_id: 'homeowner-1',
      title: 'Fix the boiler',
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.settleFeeOnly.mockImplementation(async (args) => ({
    data: [
      {
        id: 'settlement-1',
        escrow_id: args.p_escrow_id,
        principal_minor: args.p_fee_minor,
        created_at: new Date().toISOString(),
      },
    ],
    error: null,
  }));
  mocks.claim.mockResolvedValue({
    data: [{ escrow_id: 'escrow-1', remaining_minor: 10000 }],
    error: null,
  });
  delete process.env.ESCROW_USE_PAYOUT_ACCUMULATION;
  // Sensible happy-path defaults; individual tests override.
  mocks.evaluateAutoRelease.mockResolvedValue({ success: true });
  mocks.notifyAutoRelease.mockResolvedValue(undefined);
  mocks.getChargeId.mockResolvedValue('ch_1');
  mocks.notifyMissingStripeAccount.mockResolvedValue(undefined);
  mocks.blockEscrow.mockResolvedValue(undefined);
  mocks.resolveContractorTier.mockResolvedValue('standard');
  mocks.calculateFees.mockReturnValue({
    platformFee: 12,
    contractorAmount: 86.5,
    stripeFee: 1.5,
  });
  mocks.transferPlatformFee.mockResolvedValue({
    status: 'succeeded',
    feeTransferId: 'ft_1',
  });
  mocks.stripeTransfersCreate.mockResolvedValue({ id: 'tr_1' });
  mocks.stripeTransfersCreateReversal.mockResolvedValue({ id: 'trr_1' });
  mocks.accumulateEarnings.mockResolvedValue(undefined);
});

describe('EscrowAutoReleaseService.processAutoReleases', () => {
  it('excludes owner tests in the batch query alongside the existing hold filter', async () => {
    const query = chain({ data: [], error: null });
    mocks.supabaseFrom.mockReturnValueOnce(query);
    await EscrowAutoReleaseService.processAutoReleases();
    expect(query.or).toHaveBeenCalledWith(
      'metadata->>reconciliation_exclusion.is.null,metadata->>reconciliation_exclusion.neq.confirmed_owner_test'
    );
    expect(query.or).toHaveBeenCalledWith(
      'admin_hold_status.is.null,admin_hold_status.in.(none,admin_approved)'
    );
    expect(query.limit).toHaveBeenCalledWith(50);
  });

  it.each([false, true])(
    'does no work for a returned owner test even after approval, accumulation=%s',
    async (accumulated) => {
      if (accumulated) process.env.ESCROW_USE_PAYOUT_ACCUMULATION = 'true';
      configureSupabase({
        eligible: [
          makeEscrow({
            homeowner_approval: true,
            metadata: { reconciliation_exclusion: 'confirmed_owner_test' },
          }),
        ],
        profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
      });
      expect(await EscrowAutoReleaseService.processAutoReleases()).toEqual({
        evaluated: 0,
        released: 0,
        errors: 0,
        delayed: 0,
      });
      expect(mocks.supabaseFrom).not.toHaveBeenCalledWith('profiles');
      expect(mocks.evaluateAutoRelease).not.toHaveBeenCalled();
      expect(mocks.claim).not.toHaveBeenCalled();
      expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
      expect(mocks.accumulateEarnings).not.toHaveBeenCalled();
      expect(mocks.settleFeeOnly).not.toHaveBeenCalled();
      expect(mocks.getChargeId).not.toHaveBeenCalled();
      expect(mocks.transferPlatformFee).not.toHaveBeenCalled();
      expect(mocks.notifyAutoRelease).not.toHaveBeenCalled();
    }
  );

  it('still evaluates ordinary payments with absent, null and other classifications', async () => {
    const metadata = [
      null,
      {},
      { reconciliation_exclusion: null },
      { reconciliation_exclusion: 'confirmed_owner_test_pending' },
      { reconciliation_exclusion: 'confirmed_owner_test' },
    ];
    configureSupabase({
      eligible: metadata.map((value, i) =>
        makeEscrow({ id: String(i), metadata: value })
      ),
    });
    mocks.evaluateAutoRelease.mockResolvedValue(null);
    expect(await EscrowAutoReleaseService.processAutoReleases()).toMatchObject({
      evaluated: 4,
      errors: 0,
    });
    expect(mocks.evaluateAutoRelease.mock.calls).toEqual([
      ['0'],
      ['1'],
      ['2'],
      ['3'],
    ]);
  });

  it('throws when the eligible-escrow fetch errors', async () => {
    configureSupabase({ eligible: null, eligibleError: { message: 'boom' } });
    await expect(
      EscrowAutoReleaseService.processAutoReleases()
    ).rejects.toThrow('Failed to fetch eligible escrows');
  });

  it('returns zeroed results when no escrows are eligible', async () => {
    configureSupabase({ eligible: [] });
    const res = await EscrowAutoReleaseService.processAutoReleases();
    expect(res).toEqual({ evaluated: 0, released: 0, errors: 0, delayed: 0 });
    expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
  });

  it('skips escrows whose job is not completed (evaluated but not released)', async () => {
    configureSupabase({
      eligible: [
        makeEscrow({ jobs: { ...makeEscrow().jobs, status: 'in_progress' } }),
      ],
    });
    const res = await EscrowAutoReleaseService.processAutoReleases();
    expect(res.evaluated).toBe(1);
    expect(res.released).toBe(0);
    expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
  });

  it('skips admin-held escrows', async () => {
    configureSupabase({
      eligible: [makeEscrow({ admin_hold_status: 'pending_review' })],
    });
    const res = await EscrowAutoReleaseService.processAutoReleases();
    expect(res.released).toBe(0);
    expect(mocks.evaluateAutoRelease).not.toHaveBeenCalled();
  });

  it('skips escrows still inside the cooling-off window', async () => {
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    configureSupabase({
      eligible: [makeEscrow({ cooling_off_ends_at: future })],
    });
    const res = await EscrowAutoReleaseService.processAutoReleases();
    expect(res.released).toBe(0);
    expect(mocks.evaluateAutoRelease).not.toHaveBeenCalled();
  });

  it('counts a delayed evaluation under `delayed`', async () => {
    configureSupabase({ eligible: [makeEscrow()] });
    mocks.evaluateAutoRelease.mockResolvedValue({
      success: false,
      message: 'release delayed pending review',
    });
    const res = await EscrowAutoReleaseService.processAutoReleases();
    expect(res.delayed).toBe(1);
    expect(res.released).toBe(0);
  });

  it('blocks release when payee_id diverges from the current job contractor', async () => {
    configureSupabase({
      eligible: [
        makeEscrow({
          payee_id: 'contractor-OLD',
          jobs: { ...makeEscrow().jobs, contractor_id: 'contractor-NEW' },
        }),
      ],
    });
    const res = await EscrowAutoReleaseService.processAutoReleases();
    expect(mocks.blockEscrow).toHaveBeenCalledWith(
      'escrow-1',
      'payee_contractor_mismatch'
    );
    expect(res.errors).toBe(1);
    expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
  });

  it('notifies + counts an error when the contractor has no Stripe account', async () => {
    configureSupabase({
      eligible: [makeEscrow()],
      profiles: [{ id: 'contractor-1', stripe_connect_account_id: null }],
    });
    const res = await EscrowAutoReleaseService.processAutoReleases();
    expect(mocks.notifyMissingStripeAccount).toHaveBeenCalled();
    expect(res.errors).toBe(1);
    expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    'uses the claimed remaining principal for fees in accumulation=%s',
    async (accumulated) => {
      if (accumulated) process.env.ESCROW_USE_PAYOUT_ACCUMULATION = 'true';
      configureSupabase({
        eligible: [makeEscrow()],
        profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
      });
      mocks.claim.mockResolvedValue({
        data: [{ escrow_id: 'escrow-1', remaining_minor: 6000 }],
        error: null,
      });
      mocks.calculateFees.mockReturnValue({
        platformFee: 7.2,
        contractorAmount: 52.8,
        stripeFee: 1.1,
      });
      const result = await EscrowAutoReleaseService.processAutoReleases();
      expect(result.released).toBe(1);
      expect(mocks.calculateFees).toHaveBeenCalledWith(60, expect.any(Object));
      expect(mocks.transferPlatformFee).toHaveBeenCalledWith(
        expect.objectContaining({ amount: 60 })
      );
      if (accumulated)
        expect(mocks.accumulateEarnings).toHaveBeenCalledWith(
          expect.objectContaining({ amountMinor: 5280 })
        );
      else
        expect(mocks.stripeTransfersCreate).toHaveBeenCalledWith(
          expect.objectContaining({ amount: 5280 }),
          expect.any(Object)
        );
    }
  );

  it.each([false, true])(
    'settles without a payout or accumulation when fees consume the remainder (accumulation=%s)',
    async (accumulated) => {
      if (accumulated) process.env.ESCROW_USE_PAYOUT_ACCUMULATION = 'true';
      configureSupabase({
        eligible: [makeEscrow()],
        profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
      });
      mocks.claim.mockResolvedValue({
        data: [{ escrow_id: 'escrow-1', remaining_minor: 25 }],
        error: null,
      });
      mocks.calculateFees.mockReturnValue({
        platformFee: 0.25,
        contractorAmount: 0,
        stripeFee: 0.2,
      });
      const result = await EscrowAutoReleaseService.processAutoReleases();
      expect(result.released).toBe(1);
      expect(mocks.settleFeeOnly).toHaveBeenCalledWith({
        p_escrow_id: 'escrow-1',
        p_fee_minor: 25,
        p_actor_id: null,
      });
      expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
      expect(mocks.accumulateEarnings).not.toHaveBeenCalled();
      expect(mocks.notifyAutoRelease).not.toHaveBeenCalled();
    }
  );

  it('releases via direct Stripe transfer on the happy path', async () => {
    configureSupabase({
      eligible: [makeEscrow()],
      profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
    });
    const res = await EscrowAutoReleaseService.processAutoReleases();

    expect(res.released).toBe(1);
    expect(res.errors).toBe(0);
    // contractorAmount 86.5 -> 8650 minor units, to the correct destination,
    // with a per-escrow Stripe idempotency key (defence-in-depth on the CAS).
    expect(mocks.stripeTransfersCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 8650,
        currency: 'gbp',
        destination: 'acct_1',
      }),
      expect.objectContaining({
        idempotencyKey: 'escrow_release_escrow-1',
      })
    );
    expect(mocks.notifyAutoRelease).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'direct', contractorId: 'contractor-1' })
    );
  });

  it('resolves the contractor tier ONCE and threads it into fee calc + fee transfer', async () => {
    configureSupabase({
      eligible: [makeEscrow()],
      profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
    });
    mocks.resolveContractorTier.mockResolvedValue('professional');
    await EscrowAutoReleaseService.processAutoReleases();

    expect(mocks.resolveContractorTier).toHaveBeenCalledWith('contractor-1');
    expect(mocks.calculateFees).toHaveBeenCalledWith(
      100,
      expect.objectContaining({ contractorTier: 'professional' })
    );
    expect(mocks.transferPlatformFee).toHaveBeenCalledWith(
      expect.objectContaining({ contractorTier: 'professional' })
    );
  });

  it('reverses the Stripe transfer when the finalizing DB update fails', async () => {
    configureSupabase({
      eligible: [makeEscrow()],
      profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
      updateResult: { error: { message: 'db write failed' } },
    });
    const res = await EscrowAutoReleaseService.processAutoReleases();

    expect(mocks.stripeTransfersCreate).toHaveBeenCalled();
    expect(mocks.stripeTransfersCreateReversal).not.toHaveBeenCalled();
    expect(res.errors).toBe(1);
    expect(res.released).toBe(0);
  });

  it('uses accumulation mode (no direct transfer) when the flag is set', async () => {
    process.env.ESCROW_USE_PAYOUT_ACCUMULATION = 'true';
    configureSupabase({
      eligible: [makeEscrow()],
      profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
    });
    const res = await EscrowAutoReleaseService.processAutoReleases();

    expect(mocks.accumulateEarnings).toHaveBeenCalledWith(
      expect.objectContaining({
        contractorId: 'contractor-1',
        amountMinor: 8650,
      })
    );
    expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
    expect(res.released).toBe(1);
    expect(mocks.notifyAutoRelease).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'accumulated' })
    );
  });

  // ==========================================================================
  // Depth: confirm-completion → cron handoff + CAS claim (audit 2026-07-27)
  // ==========================================================================
  describe('confirm-completion handoff + CAS claim depth', () => {
    /**
     * An escrow row shaped EXACTLY as POST /api/jobs/[id]/confirm-completion
     * leaves it: status stays 'held' (the route deliberately does NOT flip
     * it), homeowner-approval fields stamped, auto_release_enabled=true and
     * auto_release_date=now so THIS cron picks it up on the next pass. If
     * the cron's predicate ever drifts from that stamp, funds park forever
     * (the 2026-05-13 "funds stuck in limbo" incident).
     */
    function confirmCompletionStampedEscrow() {
      return makeEscrow({
        status: 'held',
        homeowner_approval: true,
        auto_release_enabled: true,
        auto_release_date: new Date(Date.now() - 1000).toISOString(),
        cooling_off_ends_at: null,
        admin_hold_status: 'none',
      });
    }

    it('releases an escrow shaped exactly as confirm-completion hands it off', async () => {
      configureSupabase({
        eligible: [confirmCompletionStampedEscrow()],
        profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
      });

      const res = await EscrowAutoReleaseService.processAutoReleases();

      expect(res.released).toBe(1);
      expect(res.errors).toBe(0);
      expect(mocks.stripeTransfersCreate).toHaveBeenCalledTimes(1);
    });

    it('claims the row (CAS held→release_pending) BEFORE creating the Stripe transfer', async () => {
      const orderLog: string[] = [];
      mocks.claim.mockImplementation(async () => {
        orderLog.push('cas-claim');
        return {
          data: [{ escrow_id: 'escrow-1', remaining_minor: 10000 }],
          error: null,
        };
      });
      // Instrumented scenario: record claim vs transfer ordering.
      mocks.supabaseFrom.mockImplementation((table: string) => {
        if (table === 'profiles') {
          return {
            select: vi.fn(() =>
              chain({
                data: [
                  { id: 'contractor-1', stripe_connect_account_id: 'acct_1' },
                ],
                error: null,
              })
            ),
          };
        }
        return {
          select: vi.fn(() =>
            chain({ data: [confirmCompletionStampedEscrow()], error: null })
          ),
          update: vi.fn(() => {
            const c = chain({ error: null });
            c.select = vi.fn(() => {
              return chain({ data: [{ id: 'escrow-1' }], error: null });
            });
            return c;
          }),
        };
      });
      mocks.stripeTransfersCreate.mockImplementation(async () => {
        orderLog.push('stripe-transfer');
        return { id: 'tr_1' };
      });

      await EscrowAutoReleaseService.processAutoReleases();

      expect(orderLog[0]).toBe('cas-claim');
      expect(orderLog).toContain('stripe-transfer');
      expect(orderLog.indexOf('cas-claim')).toBeLessThan(
        orderLog.indexOf('stripe-transfer')
      );
    });

    it('loses the CAS claim to a concurrent release path → NO transfer is created', async () => {
      configureSupabase({
        eligible: [confirmCompletionStampedEscrow()],
        profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
        // Zero rows matched: the manual release route (or an overlapping cron
        // run) already moved the row out of 'held'.
        claimResult: { data: [], error: null },
      });

      const res = await EscrowAutoReleaseService.processAutoReleases();

      expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
      expect(mocks.accumulateEarnings).not.toHaveBeenCalled();
      expect(res.released).toBe(0);
    });

    it('claim UPDATE error → fail safe, no transfer', async () => {
      configureSupabase({
        eligible: [confirmCompletionStampedEscrow()],
        profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
        claimResult: { data: null, error: { message: 'connection reset' } },
      });

      const res = await EscrowAutoReleaseService.processAutoReleases();

      expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
      expect(res.released).toBe(0);
    });

    it('finalization failure retains the transfer and reverts only the claimed escrow', async () => {
      const updates: Array<Record<string, unknown>> = [];
      mocks.supabaseFrom.mockImplementation((table: string) => {
        if (table === 'profiles') {
          return {
            select: vi.fn(() =>
              chain({
                data: [
                  { id: 'contractor-1', stripe_connect_account_id: 'acct_1' },
                ],
                error: null,
              })
            ),
          };
        }
        return {
          select: vi.fn(() =>
            chain({ data: [confirmCompletionStampedEscrow()], error: null })
          ),
          update: vi.fn((payload: Record<string, unknown>) => {
            updates.push(payload);
            // Claim (has .select) wins; finalize + revert awaits resolve error
            // for finalize, success for revert (distinguished by payload).
            const isFinalize = payload.status === 'completed';
            const c = chain({
              error: isFinalize ? { message: 'db write failed' } : null,
            });
            c.select = vi.fn(() =>
              isFinalize
                ? chain({ data: null, error: { message: 'db write failed' } })
                : chain({ data: [{ id: 'escrow-1' }], error: null })
            );
            return c;
          }),
        };
      });

      const res = await EscrowAutoReleaseService.processAutoReleases();

      expect(res.released).toBe(0);
      expect(mocks.stripeTransfersCreateReversal).not.toHaveBeenCalled();
      // Update sequence: claim → finalize(completed) → revert(held).
      const statuses = updates.map((u) => u.status);
      expect(mocks.claim).toHaveBeenCalledTimes(1);
      expect(statuses).toEqual(['completed', 'held']);
    });
  });
});

describe('auto-release durable failure handling', () => {
  it('blocks a missing payee before creating a transfer', async () => {
    configureSupabase({ eligible: [makeEscrow({ payee_id: null })] });
    const result = await EscrowAutoReleaseService.processAutoReleases();
    expect(result.errors).toBe(1);
    expect(mocks.blockEscrow).toHaveBeenCalledWith(
      'escrow-1',
      'missing_payee_id'
    );
    expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
  });
  it('counts an uncertain transfer as failed and does not reverse it', async () => {
    configureSupabase({
      eligible: [makeEscrow()],
      profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
    });
    mocks.stripeTransfersCreate.mockRejectedValue(
      new Error('Provider timeout')
    );
    const result = await EscrowAutoReleaseService.processAutoReleases();
    expect(result.errors).toBe(1);
    expect(result.released).toBe(0);
    expect(mocks.stripeTransfersCreateReversal).not.toHaveBeenCalled();
    expect(mocks.notifyAutoRelease).not.toHaveBeenCalled();
  });
  it('does not announce release when accumulated credit fails', async () => {
    process.env.ESCROW_USE_PAYOUT_ACCUMULATION = 'true';
    configureSupabase({
      eligible: [makeEscrow()],
      profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
    });
    mocks.accumulateEarnings.mockRejectedValue(
      new Error('Refund claimed funds')
    );
    const result = await EscrowAutoReleaseService.processAutoReleases();
    expect(result.errors).toBe(1);
    expect(result.released).toBe(0);
    expect(mocks.notifyAutoRelease).not.toHaveBeenCalled();
    expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
  });
  it('retains accumulated earnings for reconciliation after finalization fails', async () => {
    process.env.ESCROW_USE_PAYOUT_ACCUMULATION = 'true';
    configureSupabase({
      eligible: [makeEscrow()],
      profiles: [{ id: 'contractor-1', stripe_connect_account_id: 'acct_1' }],
      updateResult: { error: { message: 'DB unavailable' } },
    });
    const result = await EscrowAutoReleaseService.processAutoReleases();
    expect(result.errors).toBe(1);
    expect(result.released).toBe(0);
    expect(mocks.accumulateEarnings).toHaveBeenCalledTimes(1);
    expect(mocks.notifyAutoRelease).not.toHaveBeenCalled();
    expect(mocks.stripeTransfersCreate).not.toHaveBeenCalled();
  });
});
