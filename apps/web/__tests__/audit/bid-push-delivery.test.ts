import { sendBidNotifications } from '@/app/api/contractor/submit-bid/notifications';
import { sendBidAcceptedNotificationsAndEmail } from '@/app/api/jobs/[id]/bids/[bidId]/accept/_helpers';

const state = vi.hoisted(() => ({
  notify: vi.fn(),
  email: vi.fn(),
}));
vi.mock('@/lib/services/notifications/NotificationService', () => ({
  NotificationService: { createNotification: state.notify },
}));
vi.mock('@/lib/env', () => ({ getAppUrl: () => 'https://example.invalid' }));
vi.mock('@/lib/email-service', () => ({
  EmailService: { sendBidNotification: state.email },
}));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: {} }));
vi.mock('@mintenance/shared', () => ({
  logger: { info: vi.fn(), error: vi.fn() },
}));

const contractor = { id: 'contractor', email: 'private@example.invalid' };
const job = { id: 'job', homeowner_id: 'owner', title: 'Garden' };
const bid = {
  jobId: job.id,
  bidAmount: 100,
  proposalText: 'Synthetic proposal',
};
const owner = { id: 'owner', email: 'owner@example.invalid' };
beforeEach(() => {
  vi.clearAllMocks();
  state.notify.mockResolvedValue('notification');
});

it.each([null, { ...owner, email: '' }, { ...owner, id: 'unrelated' }])(
  'sends a bid alert to the job owner independently of the contact profile %j',
  async (profile) => {
    await sendBidNotifications(profile, contractor, job, bid, false);
    expect(state.email).not.toHaveBeenCalled();
    expect(state.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'bid_received',
        metadata: { jobId: job.id },
        userId: job.homeowner_id,
      })
    );
    expect(state.notify.mock.calls[0][0].title).not.toContain(contractor.email);
  }
);

it('isolates a failed mailer and does not alert twice for a bid update', async () => {
  state.email.mockRejectedValueOnce(new Error('mailer unavailable'));
  const bidder = { ...contractor, first_name: 'Alex' };
  await sendBidNotifications([owner], bidder, job, bid, false);
  await sendBidNotifications([owner], bidder, job, bid, true);
  expect(state.notify).toHaveBeenCalledOnce();
  expect(state.email).toHaveBeenCalledOnce();
});

it('links both acceptance notifications to the correct job and bid', async () => {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue({ data: null }),
  };
  await sendBidAcceptedNotificationsAndEmail({
    contractorId: contractor.id,
    homeownerId: owner.id,
    bidId: 'bid',
    jobId: job.id,
    jobTitle: job.title,
    bidAmount: bid.bidAmount,
    userDb: { from: () => query } as never,
  });
  expect(state.notify).toHaveBeenCalledTimes(2);
  for (const userId of [owner.id, contractor.id]) {
    expect(state.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userId,
        type: 'bid_accepted',
        metadata: { jobId: job.id, bidId: 'bid' },
      })
    );
  }
});
