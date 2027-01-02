const state = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  failTable: '',
  rpc: vi.fn(),
  push: vi.fn(),
}));
vi.mock('@/lib/api/supabaseServer', async () => {
  const { notificationDatabase } =
    await import('./notificationDatabaseFixture');
  return { serverSupabase: { ...notificationDatabase(state), rpc: state.rpc } };
});
vi.mock('@mintenance/shared', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../agents/NotificationAgent', () => ({ NotificationAgent: {} }));
vi.mock('../NotificationPushDispatcher', () => ({
  sendPushToDevice: state.push,
}));
import { NotificationProcessorService } from '../NotificationProcessorService';
import { getTenantReportLink } from '@/lib/reports/agency-ticket';

const user = '12345678-9abc-4def-8012-345678912345';
const message = '12345678-9abc-4def-8012-345678912346';
const ticket = {
  id: '12345678-9abc-4def-8012-345678912347',
  org_id: '12345678-9abc-4def-8012-345678912348',
  property_id: '12345678-9abc-4def-8012-345678912349',
};
const processQueue = () =>
  NotificationProcessorService.processQueuedNotifications();

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-02T13:00:00Z'));
  state.rpc.mockResolvedValue({ data: true, error: null });
  state.tables = {
    notification_queue: [
      {
        id: 'queue-id',
        user_id: user,
        notification_type: 'tenant_report',
        title: 'Repair request update',
        message: 'The property team marked a repair request as reviewed.',
        action_url: null,
        metadata: { _in_app_only: true, _agency_report_update: message },
        status: 'pending',
        retry_count: 0,
        scheduled_for: new Date().toISOString(),
      },
    ],
    notifications: [],
    user_notification_preferences: [
      {
        user_id: user,
        push_enabled: true,
        in_app_enabled: true,
        disabled_types: [],
        timezone: 'Europe/London',
        quiet_hours_start: '22:00:00',
        quiet_hours_end: '07:00:00',
      },
    ],
  };
});
afterEach(() => vi.useRealTimers());

it('builds a private web link only with the actor and precise ticket, property and workspace', async () => {
  state.rpc.mockResolvedValueOnce({ data: message, error: null });
  expect(await getTenantReportLink(user, ticket)).toBe(
    '/maintenance/reports/' + message
  );
  expect(state.rpc).toHaveBeenCalledWith('agency_tenant_report_source', {
    p_actor: user,
    p_ticket: ticket.id,
    p_org: ticket.org_id,
    p_property: ticket.property_id,
  });
});
it('fails closed without disrupting ordinary ticket reads', async () => {
  state.rpc
    .mockResolvedValueOnce({ data: null, error: null })
    .mockResolvedValueOnce({ data: message + '?secret=abc', error: null })
    .mockResolvedValueOnce({ data: message, error: { code: '42501' } })
    .mockRejectedValueOnce(new Error('offline'));
  for (let i = 0; i < 4; i++)
    expect(await getTenantReportLink(user, ticket)).toBeNull();
  expect(await getTenantReportLink('', ticket)).toBeNull();
  expect(state.rpc).toHaveBeenCalledTimes(4);
});
it('uses an in-app alert without push, internal metadata or a staff link', async () => {
  expect(await processQueue()).toEqual({ queuedProcessed: 1, queuedErrors: 0 });
  expect(state.rpc).toHaveBeenCalledWith('agency_tenant_update_current', {
    p_message: message,
    p_user: user,
  });
  expect(state.tables.notification_queue[0].status).toBe('sent');
  expect(state.tables.notifications).toHaveLength(1);
  expect(state.tables.notifications[0]).toMatchObject({
    user_id: user,
    action_url: null,
    id: 'queue-id',
  });
  expect(state.tables.notifications[0]).not.toHaveProperty('metadata');
  expect(state.push).not.toHaveBeenCalled();
});
it('checks current eligibility again after quiet hours and cancels stale delivery', async () => {
  vi.setSystemTime(new Date('2027-01-02T23:00:00Z'));
  await processQueue();
  expect(state.tables.notification_queue[0].status).toBe('pending');
  expect(state.tables.notifications).toHaveLength(0);
  vi.setSystemTime(new Date('2027-01-03T08:00:00Z'));
  state.rpc.mockResolvedValueOnce({ data: false, error: null });
  await processQueue();
  expect(state.rpc).toHaveBeenCalledTimes(2);
  expect(state.tables.notification_queue[0].status).toBe('cancelled');
  expect(state.tables.notifications).toHaveLength(0);
  expect(state.push).not.toHaveBeenCalled();
});
it.each([
  { status: 'failed_push' },
  { metadata: { _agency_report_update: message } },
  { metadata: { _agency_report_update: 'invalid', _in_app_only: true } },
  { action_url: '/private' },
])('blocks malformed or misrouted progress alerts %#', async (changes) => {
  Object.assign(state.tables.notification_queue[0], changes);
  await processQueue();
  expect(state.tables.notification_queue[0].status).toBe('cancelled');
  expect(state.tables.notifications).toHaveLength(0);
  expect(state.push).not.toHaveBeenCalled();
});
it('leaves a recoverable claim if authorisation is temporarily unavailable', async () => {
  state.rpc.mockResolvedValueOnce({ data: null, error: { code: 'PGRST202' } });
  expect(await processQueue()).toMatchObject({ queuedErrors: 1 });
  expect(state.tables.notification_queue[0].status).toBe('pending');
  expect(state.tables.notifications).toHaveLength(0);
  expect(state.push).not.toHaveBeenCalled();
});
it('honours the type mute', async () => {
  state.tables.user_notification_preferences[0].disabled_types = [
    'tenant_report',
  ];
  await processQueue();
  expect(state.tables.notification_queue[0].status).toBe('cancelled');
  expect(state.tables.notifications).toHaveLength(0);
  expect(state.push).not.toHaveBeenCalled();
});
