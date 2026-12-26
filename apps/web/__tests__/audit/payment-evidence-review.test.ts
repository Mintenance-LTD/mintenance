import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matchesJobFundingAgreement } from '@mintenance/api-contracts';
import { HomeownerApprovalReminderService } from '@/lib/services/escrow/HomeownerApprovalReminderService';
import { checkAutoApprovalEligibility } from '@/lib/services/escrow/homeowner-approval/auto-approval';
import { notifyAutoRelease } from '@/lib/services/escrow/escrow-release-notifications';
import { releaseBasis } from '@/lib/services/escrow/approval-evidence';

const m = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  approve: vi.fn(),
  notify: vi.fn(),
}));
vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: m.from, rpc: m.rpc },
}));
vi.mock('@/lib/services/escrow/HomeownerApprovalService', () => ({
  HomeownerApprovalService: { processAutoApproval: m.approve },
}));
vi.mock('@/lib/services/notifications/NotificationService', () => ({
  NotificationService: { createNotification: m.notify },
}));
vi.mock('@mintenance/shared', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
const jobs = {
  id: 'job',
  title: 'Roof',
  payer_user_id: 'payer',
  homeowner_id: 'owner',
};
const due = '2026-10-11T09:00:00Z';
const chain = (data: unknown) => {
  const q: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const method of [
    'select',
    'in',
    'eq',
    'is',
    'lte',
    'or',
    'order',
    'limit',
    'single',
  ])
    q[method] = vi.fn().mockReturnValue(q);
  q.then = vi.fn((resolve) => resolve({ data, error: null }));
  return q;
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-12T09:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
});
describe('funding agreement', () => {
  const agreement = {
    schemaVersion: 1,
    contractVersion: 2,
    contractId: 'contract',
    bidId: 'bid',
    currency: 'gbp',
    grossMinor: 10005,
  } as const;
  const good = {
    agreement,
    amount: 96.3,
    grossAmount: 100.05,
    creditApplied: 3.75,
    currency: 'gbp',
  };
  it('accepts exact credit plus cash', () =>
    expect(matchesJobFundingAgreement(agreement, good)).toBe(true));
  it.each([
    { agreement: { ...agreement, contractVersion: 1 } },
    { agreement: { ...agreement, schemaVersion: 2 } },
    { amount: 96.31 },
    { amount: 96.301 },
    { creditApplied: 3.76 },
    { currency: 'usd' },
  ])('rejects an altered receipt %j', (change) => {
    expect(matchesJobFundingAgreement(agreement, { ...good, ...change })).toBe(
      false
    );
  });
});
it('counts only applied approvals, routes failed evidence once and reminds the payer', async () => {
  const rows = ['applied', 'missing', 'duplicate'].map((id) => ({
    id,
    jobs,
    auto_approval_date: due,
  }));
  const q = chain([
    ...rows,
    { id: 'soon', jobs: [jobs], auto_approval_date: '2026-10-14T09:00:00Z' },
  ]);
  m.from.mockReturnValue(q);
  m.approve.mockResolvedValueOnce(true).mockResolvedValue(false);
  m.rpc
    .mockResolvedValueOnce({ data: true })
    .mockResolvedValueOnce({ data: false });
  m.notify.mockResolvedValue('notice');
  expect(
    await HomeownerApprovalReminderService.processPendingApprovalReminders()
  ).toEqual({
    checked: 4,
    autoApproved: 1,
    manualReviews: 1,
    remindersSent: 1,
    errors: 0,
  });
  expect(q.in).toHaveBeenCalledWith('status', [
    'held',
    'awaiting_homeowner_approval',
  ]);
  expect(m.rpc).toHaveBeenCalledWith('queue_completion_evidence_review', {
    p_escrow: 'missing',
  });
  expect(m.notify).toHaveBeenCalledWith(
    expect.objectContaining({
      userId: 'payer',
      metadata: expect.objectContaining({ daysUntilAutoApproval: 2 }),
    })
  );
});
it('keeps owner tests outside the reminder batch and skips stale results before processing', async () => {
  const metadata = { reconciliation_exclusion: 'confirmed_owner_test' };
  const q = chain([
    { id: 'overdue', jobs, metadata, auto_approval_date: due },
    { id: 'soon', jobs, metadata, auto_approval_date: '2026-10-14T09:00:00Z' },
    { id: 'ordinary', jobs, metadata: null, auto_approval_date: due },
  ]);
  m.from.mockReturnValue(q);
  m.approve.mockResolvedValue(true);
  expect(
    await HomeownerApprovalReminderService.processPendingApprovalReminders()
  ).toEqual({
    checked: 1,
    remindersSent: 0,
    autoApproved: 1,
    manualReviews: 0,
    errors: 0,
  });
  expect(q.or).toHaveBeenCalledWith(
    'metadata->>reconciliation_exclusion.is.null,metadata->>reconciliation_exclusion.neq.confirmed_owner_test'
  );
  expect(q.limit).toHaveBeenCalledWith(100);
  expect(m.approve).toHaveBeenCalledExactlyOnceWith('ordinary');
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.notify).not.toHaveBeenCalled();
});
it('rejects confirmed owner tests on the individual auto-approval check', async () => {
  m.from.mockReturnValueOnce(
    chain({
      job_id: 'job',
      metadata: { reconciliation_exclusion: 'confirmed_owner_test' },
      auto_release_enabled: true,
      auto_approval_date: due,
      photo_verification_status: 'verified',
      photo_quality_passed: true,
      timestamp_verified: true,
      geolocation_verified: true,
      photo_verification_score: 1,
    })
  );
  expect(await checkAutoApprovalEligibility('overdue')).toBe(false);
  expect(m.from).toHaveBeenCalledTimes(1);
});
it('does not count a failed notification as sent', async () => {
  m.from.mockReturnValue(
    chain([{ id: 'soon', jobs, auto_approval_date: '2026-10-14T09:00:00Z' }])
  );
  m.notify.mockResolvedValue(null);
  expect(
    await HomeownerApprovalReminderService.processPendingApprovalReminders()
  ).toMatchObject({ remindersSent: 0, errors: 1 });
});
it.each([
  [null, false],
  [0.69, false],
  [0.7, true],
  [0.8, true],
  [1.1, false],
] as const)('verifies a real score of %s', async (score, expected) => {
  m.from
    .mockReturnValueOnce(
      chain({
        id: 'e',
        job_id: 'job',
        auto_release_enabled: true,
        auto_approval_date: due,
        photo_verification_status: 'verified',
        photo_quality_passed: true,
        timestamp_verified: true,
        geolocation_verified: true,
        photo_verification_score: score,
      })
    )
    .mockReturnValueOnce(chain([]))
    .mockReturnValueOnce(chain({ status: 'completed' }));
  expect(await checkAutoApprovalEligibility('e')).toBe(expected);
});
it.each(['inspection', 'automatic'] as const)(
  'sends both parties the correct %s message after a retry',
  async (source) => {
    const basis = releaseBasis({
      approval_source: source,
      homeowner_approval: true,
      homeowner_inspection_completed: source === 'inspection',
      payer_id: 'payer',
      approval_actor_id: source === 'inspection' ? 'payer' : null,
      homeowner_approval_at: due,
      release_reason: 'auto_release',
      cooling_off_ends_at: due,
    });
    await notifyAutoRelease({
      escrowId: 'e',
      jobId: 'j',
      jobTitle: 'Roof',
      contractorId: 'worker',
      homeownerId: 'payer',
      contractorAmount: 10,
      mode: 'direct',
      basis,
    });
    expect(m.notify).toHaveBeenCalledTimes(2);
    for (const [args] of m.notify.mock.calls)
      expect(args.message).toContain(
        source === 'inspection' ? '48-hour' : '7-day'
      );
  }
);
