import { beforeEach, expect, it, vi } from 'vitest';

const { from, inboxCount } = vi.hoisted(() => ({
  from: vi.fn(),
  inboxCount: vi.fn(),
}));
vi.mock('@/lib/api/supabaseServer', () => ({ serverSupabase: { from } }));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_options: unknown, handler: unknown) => handler,
}));
vi.mock('@/lib/notifications/inbox', () => ({
  fetchWebUnreadCount: inboxCount,
}));
vi.mock('@/lib/notifications/property-invitations', () => ({
  syncPropertyInvitationNotifications: vi.fn(),
}));

import { GET as counts } from '@/app/api/notifications/counts/route';
import { GET as daily } from '@/app/api/contractor/daily-rundown/route';

const query = () => ({
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  in: vi.fn().mockReturnThis(),
  lte: vi.fn().mockReturnThis(),
  gte: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  limit: vi.fn().mockReturnThis(),
  count: 4,
  data: [] as { status: string }[],
  error: null as Error | null,
});

const get = (handler: unknown, role = 'contractor') =>
  (
    handler as (
      req: Request,
      context: { user: { id: string; role: string } }
    ) => Promise<Response>
  )(new Request('http://localhost/'), { user: { id: 'account-1', role } });

beforeEach(() => {
  vi.clearAllMocks();
  from.mockImplementation(query);
  inboxCount.mockResolvedValue(3);
});

it.each(['contractor', 'homeowner'])(
  'uses the web inbox count for the %s sidebar',
  async (role) => {
    const response = await get(counts, role);
    expect(inboxCount).toHaveBeenCalledWith('account-1');
    expect(from).not.toHaveBeenCalledWith('notifications');
    expect((await response.json()).counts).toMatchObject({
      notifications: 3,
      messages: 4,
    });
  }
);

it('counts only active, unarchived work and distinguishes disputed work in the rundown', async () => {
  const jobs = query();
  jobs.data = [
    { status: 'assigned' },
    { status: 'in_progress' },
    { status: 'disputed' },
  ];
  from.mockImplementation((table) => (table === 'jobs' ? jobs : query()));
  const response = await get(daily);
  expect(jobs.eq).toHaveBeenCalledWith('contractor_id', 'account-1');
  expect(jobs.is).toHaveBeenCalledWith('archived_at', null);
  expect(jobs.in).toHaveBeenCalledWith('status', [
    'assigned',
    'in_progress',
    'disputed',
  ]);
  const result = await response.json();
  expect(result.stats.assignedJobs + result.stats.activeJobs).toBe(3);
  expect(result.highlights).toContain('1 job under dispute');
  expect(result.highlights).toContain('1 job in progress');
});
it('does not turn a failed jobs query into a zero balance of work', async () => {
  const jobs = query();
  jobs.error = new Error('jobs unavailable');
  from.mockImplementation((table) => (table === 'jobs' ? jobs : query()));
  await expect(get(daily)).rejects.toThrow('jobs unavailable');
});

it('reports the recorded net payout in pence on the UK release day', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-07-05T23:15:00Z'));
    const payments = {
      ...query(),
      data: [
        { amount: '10.00', contractor_payout: '9.25' },
        { amount: '1.50', platform_fee: '0.10' },
      ],
    };
    from.mockImplementation((table) =>
      table === 'escrow_transactions' ? payments : query()
    );
    const result = await (await get(daily)).json();
    expect(payments.gte).toHaveBeenCalledWith(
      'released_at',
      '2026-07-05T23:00:00.000Z'
    );
    expect(payments.eq).toHaveBeenCalledWith('payee_id', 'account-1');
    expect(result.date).toBe('2026-07-06');
    expect(result.stats.todayEarnings).toBe(1065);
    expect(result.highlights).toContain('£10.65 net released today');
  } finally {
    vi.useRealTimers();
  }
});
