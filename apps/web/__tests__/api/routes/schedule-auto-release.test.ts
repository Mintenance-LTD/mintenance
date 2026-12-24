/**
 * The legacy completion path may start a 7-day review clock and record photo
 * quality and location. Only independent evidence review can verify the work.
 *
 * Route helper: apps/web/app/api/jobs/[id]/photos/after/_schedule-auto-release.ts
 *
 * Focus: the money-critical safe default — geolocation_verified must only be
 * true when an after-photo actually carries within-threshold geo proof; a
 * quality-passed but geo-less completion must stamp geolocation_verified=false
 * so evaluate.ts keeps the row on manual-approval-only.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  calculateAutoReleaseDate: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: (...a: unknown[]) => mocks.from(...a) },
}));
vi.mock('@mintenance/shared', () => ({ logger: mocks.logger }));
vi.mock('@/lib/services/agents/EscrowReleaseAgent', () => ({
  EscrowReleaseAgent: {
    calculateAutoReleaseDate: mocks.calculateAutoReleaseDate,
  },
}));

import { scheduleAutoReleaseForCompletion } from '@/app/api/jobs/[id]/photos/after/_schedule-auto-release';

interface EscrowRow {
  id: string;
  auto_release_date: string | null;
  auto_approval_date: string | null;
  homeowner_approval: boolean | null;
  evidence_review_ticket_id?: string | null;
  auto_release_enabled?: boolean;
  admin_hold_status?: string | null;
}
type AfterPhoto = {
  verified: boolean | null;
  geolocation_verified: boolean | null;
};

// Captured escrow UPDATE payloads, in call order.
let escrowUpdates: Array<Record<string, unknown>>;

/**
 * Wire serverSupabase.from() for one run: the escrow read (.single()), the
 * job_photos_metadata read (awaited after .eq()), and any escrow update.
 */
function wire(escrowRow: EscrowRow | null, afterPhotos: AfterPhoto[]) {
  escrowUpdates = [];
  mocks.from.mockImplementation((table: string) => {
    if (table === 'job_photos_metadata') {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = () => b;
      // awaited directly after the final .eq()
      b.then = (resolve: (v: unknown) => unknown) =>
        resolve({ data: afterPhotos, error: null });
      return b;
    }
    // escrow_transactions — read (single) or update (thenable after .is())
    const b: Record<string, unknown> = { _update: false };
    b.select = () => b;
    b.eq = () => b;
    b.is = () => b;
    b.limit = () => b;
    b.update = (payload: Record<string, unknown>) => {
      b._update = true;
      escrowUpdates.push(payload);
      return b;
    };
    b.single = () => Promise.resolve({ data: escrowRow, error: null });
    b.maybeSingle = () =>
      Promise.resolve({ data: { id: escrowRow?.id }, error: null });
    b.then = (resolve: (v: unknown) => unknown) =>
      resolve({ data: null, error: null });
    return b;
  });
}

const HELD_UNAPPROVED: EscrowRow = {
  id: 'esc-1',
  auto_release_date: null,
  auto_approval_date: null,
  homeowner_approval: false,
  auto_release_enabled: true,
  evidence_review_ticket_id: null,
  admin_hold_status: null,
};

beforeEach(() => {
  mocks.calculateAutoReleaseDate.mockResolvedValue(undefined);
});

describe('scheduleAutoReleaseForCompletion — approval clock + verification stamp', () => {
  it('records the review date, quality and location without declaring the work verified', async () => {
    wire(HELD_UNAPPROVED, [{ verified: true, geolocation_verified: true }]);

    await scheduleAutoReleaseForCompletion('job-1', 'contractor-1');

    const stamp = escrowUpdates.find((u) => 'auto_approval_date' in u);
    expect(stamp).toBeDefined();
    expect(stamp!.photo_quality_passed).toBe(true);
    expect(stamp!.geolocation_verified).toBe(true);
    expect(mocks.logger.error).not.toHaveBeenCalled();
    for (const update of escrowUpdates) {
      expect(update).not.toHaveProperty('photo_verification_status');
      expect(update).not.toHaveProperty('photo_verification_score');
      expect(update).not.toHaveProperty('timestamp_verified');
    }
    // 7-day clock in the future
    expect(
      new Date(stamp!.auto_approval_date as string).getTime()
    ).toBeGreaterThan(Date.now());
  });

  it.each([
    { evidence_review_ticket_id: 'ticket-1' },
    { auto_release_enabled: false },
    { admin_hold_status: 'pending_review' },
    { admin_hold_status: 'admin_hold' },
  ])('leaves a blocked escrow untouched for %o', async (hold) => {
    wire({ ...HELD_UNAPPROVED, ...hold }, [
      { verified: true, geolocation_verified: true },
    ]);

    await scheduleAutoReleaseForCompletion('job-1', 'contractor-1');

    expect(escrowUpdates).toHaveLength(0);
    expect(mocks.calculateAutoReleaseDate).not.toHaveBeenCalled();
    expect(mocks.logger.error).not.toHaveBeenCalled();
  });

  it('stamps geolocation_verified=false when no after-photo has geo proof (safe default)', async () => {
    wire(HELD_UNAPPROVED, [{ verified: true, geolocation_verified: null }]);

    await scheduleAutoReleaseForCompletion('job-1', 'contractor-1');

    const stamp = escrowUpdates.find((u) => 'auto_approval_date' in u);
    expect(stamp).toBeDefined();
    // quality passed but no location proof -> must NOT be eligible for
    // unattended release; evaluate.ts gate 3 requires geolocation_verified.
    expect(stamp!.photo_quality_passed).toBe(true);
    expect(stamp!.geolocation_verified).toBe(false);
  });

  it('does NOT stamp the approval clock when the homeowner already approved', async () => {
    wire({ ...HELD_UNAPPROVED, homeowner_approval: true }, [
      { verified: true, geolocation_verified: true },
    ]);

    await scheduleAutoReleaseForCompletion('job-1', 'contractor-1');

    expect(
      escrowUpdates.find((u) => 'auto_approval_date' in u)
    ).toBeUndefined();
  });

  it('does NOT re-stamp when auto_approval_date is already set', async () => {
    wire(
      { ...HELD_UNAPPROVED, auto_approval_date: '2026-07-01T00:00:00.000Z' },
      [{ verified: true, geolocation_verified: true }]
    );

    await scheduleAutoReleaseForCompletion('job-1', 'contractor-1');

    expect(
      escrowUpdates.find((u) => 'auto_approval_date' in u)
    ).toBeUndefined();
  });
});
