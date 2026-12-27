const state = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  failTable: '',
  fetch: vi.fn(),
  logError: vi.fn(),
  pushEnabled: true,
}));

vi.mock('@mintenance/shared', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: state.logError },
}));
vi.mock('../../agents/NotificationAgent', () => ({
  NotificationAgent: {
    getNotificationPriority: () => 'normal',
    shouldSendImmediately: async () => ({ immediate: true }),
  },
}));
vi.mock('@/lib/api/with-api-handler', () => ({
  withApiHandler: (_options: unknown, handler: unknown) => handler,
}));
vi.mock('../NotificationPreferenceResolver', () => ({
  loadPreferences: async () => ({
    push_enabled: state.pushEnabled,
    in_app_enabled: true,
  }),
  isTypeDisabled: () => false,
  nextQuietHoursEndUTC: () => null,
  isAlwaysOnType: () => false,
}));
vi.mock('@/lib/api/supabaseServer', async () => {
  const { notificationDatabase } =
    await import('./notificationDatabaseFixture');
  return { serverSupabase: notificationDatabase(state) };
});

import { sendPushToDevice } from '../NotificationPushDispatcher';
import { NotificationProcessorService } from '../NotificationProcessorService';
import { scheduleTravelAlert } from '../TravelAlert';
import { processPushReceipts, pushTokenHash } from '../PushReceiptService';
import { reconcilePushAttempts } from '../PushAttemptService';
import { POST as requestLocation } from '@/app/api/jobs/[id]/request-location/route';

const params = {
  userId: 'owner',
  title: 'Synthetic update',
  body: 'Test',
  notificationType: 'job_update',
  notificationId: 'notification',
};
const tokenA = 'ExponentPushToken[token-a]';
const tokenB = 'ExpoPushToken[token-b]';

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', state.fetch);
  state.failTable = '';
  state.pushEnabled = true;
  state.tables = {
    user_push_tokens: [
      {
        id: 'device-a',
        user_id: 'owner',
        push_token: tokenA,
        platform: 'android',
      },
      { id: 'device-b', user_id: 'owner', push_token: tokenB, platform: 'ios' },
      {
        id: 'other-device',
        user_id: 'other',
        push_token: 'ExpoPushToken[other]',
      },
    ],
    notifications: [
      { id: 'notification', user_id: 'owner', read: false, push_sent: false },
    ],
    notification_queue: [],
    push_delivery_receipts: [],
    push_dispatch_attempts: [],
  };
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function response(data: unknown) {
  return { ok: true, json: async () => ({ data }) };
}

function activeJourney() {
  state.tables.contractor_trips = [
    {
      id: 'trip',
      job_id: 'job',
      contractor_id: 'contractor',
      status: 'en_route',
      started_at: new Date(Date.now() - 300000).toISOString(),
      job: {
        homeowner_id: 'owner',
        contractor_id: 'contractor',
        status: 'assigned',
      },
    },
  ];
  const fix = {
    job_id: 'job',
    contractor_id: 'contractor',
    is_active: true,
    is_sharing_location: true,
    context: 'traveling',
    eta_minutes: 9,
    location_timestamp: new Date().toISOString(),
  };
  state.tables.contractor_locations = [fix];
  state.fetch.mockResolvedValue(
    response([
      { status: 'ok', id: 'a' },
      { status: 'ok', id: 'b' },
    ])
  );
  return fix;
}

it('delivers the nearest ETA once per trip across retries, speed changes and duplicate devices', async () => {
  const fix = activeJourney();
  for (const eta of [15, 9, 7, 3, 2, 8, 0]) {
    fix.eta_minutes = eta;
    await Promise.all([
      scheduleTravelAlert('contractor', 'job'),
      scheduleTravelAlert('contractor', 'job'),
    ]);
    await NotificationProcessorService.processQueuedNotifications();
  }
  expect(state.tables.notification_queue).toHaveLength(2);
  expect(
    state.tables.notifications.filter((n) => n.type === 'contractor_eta')
  ).toHaveLength(2);
  expect(state.fetch).toHaveBeenCalledTimes(2);
  for (const [index, mins] of [9, 3].entries()) {
    const [android, ios] = JSON.parse(state.fetch.mock.calls[index][1].body);
    expect(android).toMatchObject({
      channelId: 'job-updates',
      ttl: 60,
      priority: 'high',
      body: `Estimated arrival in about ${mins} minutes.`,
      data: { type: 'contractor_eta', recipientUserId: 'owner', jobId: 'job' },
    });
    expect(ios).not.toHaveProperty('channelId');
    expect(ios.body).toBe(android.body);
    expect(android.data).not.toHaveProperty('contractorId');
  }
});

it('does not deliver stale ETA rows or share a reassigned or closed journey', async () => {
  const fix = activeJourney();
  expect(await scheduleTravelAlert('other', 'job')).toBeUndefined();
  const active = state.tables.contractor_trips[0].job;
  state.tables.contractor_trips[0].job = [
    { ...active, archived_at: new Date().toISOString() },
  ];
  expect(await scheduleTravelAlert('contractor', 'job')).toBeUndefined();
  state.tables.contractor_trips[0].job = [active];
  fix.is_sharing_location = false;
  expect(await scheduleTravelAlert('contractor', 'job')).toBeUndefined();
  fix.is_sharing_location = true;
  fix.location_timestamp = new Date(Date.now() - 100000).toISOString();
  expect(await scheduleTravelAlert('contractor', 'job')).toBeUndefined();
  fix.location_timestamp = new Date().toISOString();
  const id = await scheduleTravelAlert('contractor', 'job');
  expect(id).toBeTruthy();
  state.tables.contractor_trips[0].status = 'arrived';
  await NotificationProcessorService.processQueuedNotifications({ id: id! });
  expect(state.tables.notification_queue[0].status).toBe('cancelled');
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.tables.notifications).toHaveLength(1);
});

it('delivers the departure promptly on job updates, with no free text preview', async () => {
  activeJourney();
  await sendPushToDevice({
    ...params,
    notificationType: 'contractor_en_route',
    body: 'Private destination',
  });
  const [android] = JSON.parse(state.fetch.mock.calls[0][1].body);
  expect(android).toMatchObject({
    channelId: 'job-updates',
    priority: 'high',
    ttl: 180,
    body: 'Contractor on the way.',
  });
});

it('drops delayed departure retries when the contractor has already arrived', async () => {
  activeJourney();
  state.tables.contractor_trips[0].status = 'arrived';
  state.tables.notification_queue = [
    {
      id: 'old-departure',
      user_id: 'owner',
      notification_type: 'contractor_en_route',
      status: 'failed_push',
      retry_count: 0,
      scheduled_for: new Date().toISOString(),
      metadata: { contractorId: 'contractor', tripId: 'trip', jobId: 'job' },
    },
  ];
  await NotificationProcessorService.processQueuedNotifications();
  expect(state.tables.notification_queue[0].status).toBe('cancelled');
  expect(state.fetch).not.toHaveBeenCalled();
});

it('claims only the settled refund push, once, without another inbox row or amount on screen', async () => {
  activeJourney();
  state.tables.notification_queue = ['settled', 'unrelated'].map((id) => ({
    id,
    user_id: 'owner',
    status: 'failed_push',
    title: 'Refund confirmed',
    notification_type: 'payment',
    message: 'Private refund amount',
    scheduled_for: new Date().toISOString(),
    retry_count: 0,
    metadata: {
      refundOperationId: id,
      original_notification_id: 'notification',
    },
  }));
  const target = { refundOperationId: 'settled' };
  await NotificationProcessorService.processQueuedNotifications(target);
  await NotificationProcessorService.processQueuedNotifications(target);
  expect(state.fetch).toHaveBeenCalledTimes(1);
  expect(state.tables.notifications).toHaveLength(1);
  expect(state.tables.notification_queue.map((row) => row.status)).toEqual([
    'sent',
    'failed_push',
  ]);
  const [android] = JSON.parse(state.fetch.mock.calls[0][1].body);
  expect(android).toMatchObject({
    channelId: 'payments',
    priority: 'high',
    body: 'Refund confirmed. Open the app for details.',
  });
  expect(android.data).not.toHaveProperty('refundOperationId');
});

it('keeps previews and arbitrary metadata off shared devices', async () => {
  state.fetch.mockResolvedValue(
    response([
      { status: 'ok', id: 'a' },
      { status: 'ok', id: 'b' },
    ])
  );
  await sendPushToDevice({
    ...params,
    notificationType: 'message_received',
    title: 'Private sender',
    body: 'Private message',
    data: {
      type: 'message_received',
      preview: 'Private message',
      senderName: 'Private sender',
      metadata: { phone: 'Private' },
      actionUrl: '/messages?name=Private',
      recipientUserId: 'forged',
    },
  });
  const body = state.fetch.mock.calls[0][1].body;
  expect(body).not.toContain('Private');
  for (const device of JSON.parse(body)) {
    expect(device.title).toBe('Mintenance');
    expect(device.data).toEqual({
      type: 'message_received',
      recipientUserId: 'owner',
    });
  }
});
it('dispatches a homeowner location request to the assigned contractor only', async () => {
  state.tables.jobs = [
    {
      id: 'job',
      title: 'Garden',
      homeowner_id: 'owner',
      contractor_id: 'other',
      status: 'assigned',
    },
  ];
  state.tables.user_push_tokens[2].platform = 'android';
  state.fetch.mockResolvedValue(response([{ status: 'ok', id: 'request' }]));
  const result = await requestLocation(
    new Request('http://localhost/api/jobs/job/request-location', {
      method: 'POST',
    }) as never,
    { user: { id: 'owner' }, params: { id: 'job' } } as never
  );
  expect(result.status).toBe(200);
  expect(state.fetch).toHaveBeenCalledOnce();
  expect(JSON.parse(state.fetch.mock.calls[0][1].body)).toEqual([
    expect.objectContaining({
      to: 'ExpoPushToken[other]',
      channelId: 'job-updates',
      data: expect.objectContaining({
        type: 'location_sharing_request',
        recipientUserId: 'other',
        jobId: 'job',
      }),
    }),
  ]);
});

it.each([
  ['message_received', 'messages'],
  ['bid_received', 'bid-notifications'],
  ['bid_accepted', 'bid-notifications'],
  ['payment_received', 'payments'],
  ['contractor_en_route', 'job-updates'],
  ['job_nearby', 'job-updates'],
  ['appointment_scheduled', 'meeting-reminders'],
  ['something_else', 'default'],
])(
  'uses the installed Android channel for %s and leaves iOS alone',
  async (type, channelId) => {
    state.fetch.mockResolvedValue(
      response([
        { status: 'ok', id: 'a' },
        { status: 'ok', id: 'b' },
      ])
    );
    await sendPushToDevice({
      ...params,
      notificationType: type,
      data: { recipientUserId: 'untrusted' },
    });
    const [android, ios] = JSON.parse(state.fetch.mock.calls[0][1].body);
    expect(android).toMatchObject({ to: tokenA, channelId, badge: 1 });
    expect(android.data.recipientUserId).toBe(params.userId);
    expect(ios).not.toHaveProperty('channelId');
  }
);

it('isolates invalid and inactive registrations from healthy devices', async () => {
  state.tables.user_push_tokens[0].is_active = false;
  state.tables.user_push_tokens.push({
    id: 'legacy',
    user_id: 'owner',
    push_token: 'native-token',
  });
  state.fetch.mockResolvedValue(response([{ status: 'ok', id: 'b' }]));
  expect((await sendPushToDevice(params)).sent).toBe(true);
  expect(JSON.parse(state.fetch.mock.calls[0][1].body)).toEqual([
    expect.objectContaining({ to: tokenB }),
  ]);
});

it('uses Expo credentials for both send and receipt lookup without storing them', async () => {
  vi.stubEnv('EXPO_PUSH_ACCESS_TOKEN', 'test-secret');
  state.fetch.mockResolvedValueOnce(
    response([
      { status: 'ok', id: 'a' },
      { status: 'ok', id: 'b' },
    ])
  );
  await sendPushToDevice(params);
  state.tables.push_delivery_receipts.push(pendingReceipt());
  state.fetch.mockResolvedValueOnce(
    response({ 'receipt-a': { status: 'ok' } })
  );
  await processPushReceipts();
  expect(state.fetch).toHaveBeenCalledTimes(2);
  for (const [, options] of state.fetch.mock.calls) {
    expect(options.headers.Authorization).toBe('Bearer test-secret');
    expect(options.body).not.toContain('test-secret');
  }
  expect(JSON.stringify(state.tables)).not.toContain('test-secret');
});

it('omits authorization when Expo push security is not configured', async () => {
  vi.stubEnv('EXPO_PUSH_ACCESS_TOKEN', '');
  state.fetch.mockResolvedValue(
    response([
      { status: 'ok', id: 'a' },
      { status: 'ok', id: 'b' },
    ])
  );
  await sendPushToDevice(params);
  expect(state.fetch.mock.calls[0][1].headers).not.toHaveProperty(
    'Authorization'
  );
});

it('does not equate HTTP 200 with acceptance; retries only the rejected device', async () => {
  state.fetch.mockResolvedValueOnce(
    response([
      { status: 'ok', id: 'ticket-a' },
      { status: 'error', details: { error: 'MessageRateExceeded' } },
    ])
  );
  const first = await sendPushToDevice(params);
  expect(first.sent).toBe(false);
  expect(first.acceptedDeviceIds).toEqual(['device-a']);
  expect(state.tables.notifications[0].push_sent).toBe(false);
  expect(state.tables.notification_queue[0].metadata).toEqual({
    original_notification_id: 'notification',
    push_accepted_device_ids: ['device-a'],
  });
  state.fetch.mockResolvedValueOnce(
    response([{ status: 'ok', id: 'ticket-b' }])
  );
  const retry = await sendPushToDevice({
    ...params,
    notificationType: undefined,
    acceptedDeviceIds: first.acceptedDeviceIds,
  });
  expect(retry.sent).toBe(true);
  expect(
    JSON.parse(state.fetch.mock.calls[1][1].body).map(
      (message: { to: string }) => message.to
    )
  ).toEqual([tokenB]);
  expect(state.tables.notifications[0]).toMatchObject({ push_sent: true });
  expect(state.tables.notifications[0]).not.toHaveProperty('delivered_at');
  expect(state.tables.notification_queue).toHaveLength(1);
});

it('removes only the rejected registered device owned by the recipient', async () => {
  state.fetch.mockResolvedValue(
    response([
      { status: 'error', details: { error: 'DeviceNotRegistered' } },
      { status: 'ok', id: 'ticket-b' },
    ])
  );
  await sendPushToDevice(params);
  expect(state.tables.user_push_tokens.map((row) => row.id)).toEqual([
    'device-b',
    'other-device',
  ]);
});

it.each([undefined, [], [{ status: 'ok', id: 'one-ticket-only' }]])(
  'does not mark malformed or incomplete ticket responses successful (%j)',
  async (tickets) => {
    state.fetch.mockResolvedValue(response(tickets));
    expect((await sendPushToDevice(params)).sent).toBe(false);
    expect(state.tables.notifications[0].push_sent).toBe(false);
    expect(state.tables.notification_queue).toHaveLength(1);
  }
);

it('queues token lookup failures instead of treating them as an empty device list', async () => {
  state.failTable = 'user_push_tokens';
  expect((await sendPushToDevice(params)).sent).toBe(false);
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.tables.notification_queue).toHaveLength(1);
});

it('reports retry persistence failure instead of logging a successful enqueue', async () => {
  state.failTable = 'notification_queue';
  state.fetch.mockResolvedValue({ ok: false, status: 503 });
  expect((await sendPushToDevice(params)).sent).toBe(false);
  expect(state.logError).toHaveBeenCalled();
});

it('batches no more than 100 devices and preserves earlier acceptance after a later network failure', async () => {
  state.tables.user_push_tokens = Array.from({ length: 101 }, (_, index) => ({
    id: `device-${index}`,
    user_id: 'owner',
    push_token: `ExpoPushToken[token-${index}]`,
  }));
  state.fetch.mockResolvedValueOnce(
    response(
      Array.from({ length: 100 }, (_, index) => ({
        status: 'ok',
        id: `ticket-${index}`,
      }))
    )
  );
  state.fetch.mockRejectedValueOnce(new Error('network unavailable'));
  const result = await sendPushToDevice(params);
  expect(result.sent).toBe(false);
  expect(result.acceptedDeviceIds).toHaveLength(100);
  expect(JSON.parse(state.fetch.mock.calls[1][1].body)).toHaveLength(1);
});

function queueRow(status = 'pending') {
  return {
    id: 'queue-1',
    user_id: 'owner',
    notification_type: 'job_update',
    title: 'Test',
    message: 'Test',
    action_url: '/jobs/synthetic',
    metadata: {},
    status,
    retry_count: 0,
    scheduled_for: new Date(Date.now() - 1000).toISOString(),
  };
}

it('keeps one in-app notification when the user has no registered device', async () => {
  state.tables.user_push_tokens = state.tables.user_push_tokens.filter(
    (device) => device.user_id !== 'owner'
  );
  state.tables.notification_queue.push(queueRow());
  await NotificationProcessorService.processQueuedNotifications();
  await NotificationProcessorService.processQueuedNotifications();
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.tables.notification_queue[0]).toMatchObject({
    status: 'failed',
    error_message: 'no_push_tokens',
    metadata: { original_notification_id: 'queue-1' },
  });
  const inbox = state.tables.notifications.filter(
    (row) => row.id === 'queue-1'
  );
  expect(inbox).toHaveLength(1);
  expect(inbox[0]).toMatchObject({ user_id: 'owner', title: 'Test' });
});

it('claims concurrent queue runs once and checkpoints before external delivery', async () => {
  state.tables.notification_queue.push(queueRow());
  state.fetch.mockImplementation(async () => {
    expect(state.tables.notification_queue[0].status).toBe('failed_push');
    return response([
      { status: 'ok', id: 'a' },
      { status: 'ok', id: 'b' },
    ]);
  });
  await Promise.all([
    NotificationProcessorService.processQueuedNotifications(),
    NotificationProcessorService.processQueuedNotifications(),
  ]);
  expect(state.fetch).toHaveBeenCalledTimes(1);
  expect(
    state.tables.notifications.filter((row) => row.id === 'queue-1')
  ).toHaveLength(1);
  expect(state.tables.notification_queue[0].status).toBe('sent');
});

it('replays an existing in-app insert without duplicating it or resetting read state', async () => {
  state.tables.notification_queue.push(queueRow());
  state.tables.notifications.push({
    id: 'queue-1',
    user_id: 'owner',
    read: true,
  });
  state.fetch.mockResolvedValue(
    response([
      { status: 'ok', id: 'a' },
      { status: 'ok', id: 'b' },
    ])
  );
  await NotificationProcessorService.processQueuedNotifications();
  expect(
    state.tables.notifications.filter((row) => row.id === 'queue-1')
  ).toEqual([{ id: 'queue-1', user_id: 'owner', read: true, push_sent: true }]);
});

it('persists partial device acceptance on the same queue row and strips internal routing fields', async () => {
  state.tables.notification_queue.push(queueRow());
  state.fetch.mockResolvedValueOnce(
    response([{ status: 'ok', id: 'a' }, { status: 'error' }])
  );
  await NotificationProcessorService.processQueuedNotifications();
  const queued = state.tables.notification_queue[0];
  expect(queued.status).toBe('failed_push');
  const [android] = JSON.parse(state.fetch.mock.calls[0][1].body);
  expect(android).toMatchObject({
    channelId: 'job-updates',
    data: { recipientUserId: 'owner', type: 'job_update' },
  });
  expect(queued.retry_count).toBe(1);
  expect(queued.metadata).toMatchObject({
    push_accepted_device_ids: ['device-a'],
  });
  queued.scheduled_for = new Date(Date.now() - 1000).toISOString();
  state.fetch.mockResolvedValueOnce(response([{ status: 'ok', id: 'b' }]));
  await NotificationProcessorService.processQueuedNotifications();
  const [message] = JSON.parse(state.fetch.mock.calls[1][1].body);
  expect(message.to).toBe(tokenB);
  expect(message.data).not.toHaveProperty('push_accepted_device_ids');
  expect(message.data).not.toHaveProperty('original_notification_id');
  expect(state.tables.notification_queue).toHaveLength(1);
  expect(queued.status).toBe('sent');
});

it('respects a push opt-out made after the initial failure', async () => {
  state.tables.notification_queue.push(queueRow('failed_push'));
  state.pushEnabled = false;
  await NotificationProcessorService.processQueuedNotifications();
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.tables.notification_queue[0].status).toBe('cancelled');
});

function pendingReceipt(id = 'receipt-a', ageHours = 1) {
  return {
    id,
    user_id: 'owner',
    device_id: 'device-a',
    token_hash: pushTokenHash(tokenA),
    status: 'pending',
    created_at: new Date(Date.now() - ageHours * 3600000).toISOString(),
    next_check_at: new Date(Date.now() - 1000).toISOString(),
  };
}

it('journals accepted tickets without retaining raw device tokens', async () => {
  state.fetch.mockResolvedValue(
    response([
      { status: 'ok', id: 'a' },
      { status: 'ok', id: 'b' },
    ])
  );
  await sendPushToDevice(params);
  expect(state.tables.push_delivery_receipts).toHaveLength(2);
  expect(state.tables.push_delivery_receipts[0]).toMatchObject({
    id: 'a',
    user_id: 'owner',
    token_hash: pushTokenHash(tokenA),
  });
  expect(JSON.stringify(state.tables.push_delivery_receipts)).not.toContain(
    'token-a'
  );
});

it('polls persisted receipts without sending another notification', async () => {
  state.tables.push_delivery_receipts.push(pendingReceipt());
  state.fetch.mockResolvedValue(response({ 'receipt-a': { status: 'ok' } }));
  expect(await processPushReceipts()).toMatchObject({
    accepted: 1,
    checked: 1,
  });
  expect(state.tables.push_delivery_receipts[0].status).toBe(
    'provider_accepted'
  );
  expect(state.fetch).toHaveBeenCalledWith(
    'https://exp.host/--/api/v2/push/getReceipts',
    expect.objectContaining({ body: JSON.stringify({ ids: ['receipt-a'] }) })
  );
  await processPushReceipts();
  expect(state.fetch).toHaveBeenCalledTimes(1);
});

it('keeps pending receipts retryable when the provider is unavailable', async () => {
  state.tables.push_delivery_receipts.push(pendingReceipt());
  state.fetch.mockResolvedValue({ ok: false });
  await expect(processPushReceipts()).rejects.toThrow('provider unavailable');
  expect(state.tables.push_delivery_receipts[0].status).toBe('pending');
});

it.each([false, true])(
  'invalidates only the exact rejected device token, rotated=%s',
  async (rotated) => {
    state.tables.push_delivery_receipts.push(pendingReceipt());
    if (rotated)
      state.tables.user_push_tokens[0].push_token = 'replacement-token';
    state.fetch.mockResolvedValue(
      response({
        'receipt-a': {
          status: 'error',
          details: { error: 'DeviceNotRegistered' },
        },
      })
    );
    expect(await processPushReceipts()).toMatchObject({ failed: 1 });
    expect(
      state.tables.user_push_tokens.some((row) => row.id === 'device-a')
    ).toBe(rotated);
    expect(
      state.tables.user_push_tokens.some((row) => row.id === 'other-device')
    ).toBe(true);
  }
);

it('leaves reconciliation pending when token removal fails', async () => {
  state.tables.push_delivery_receipts.push(pendingReceipt());
  state.failTable = 'user_push_tokens';
  state.fetch.mockResolvedValue(
    response({
      'receipt-a': {
        status: 'error',
        details: { error: 'DeviceNotRegistered' },
      },
    })
  );
  await expect(processPushReceipts()).rejects.toThrow(
    'reconciliation unavailable'
  );
  expect(state.tables.push_delivery_receipts[0].status).toBe('pending');
});

it('expires missing receipts only after the provider retention window', async () => {
  state.tables.push_delivery_receipts.push(
    pendingReceipt(),
    pendingReceipt('old', 25)
  );
  state.fetch.mockResolvedValue(response({}));
  expect(await processPushReceipts()).toMatchObject({ pending: 1, expired: 1 });
});

it('does not resend an accepted push when receipt persistence fails; emits an operational error', async () => {
  state.failTable = 'push_delivery_receipts';
  state.fetch.mockResolvedValue(
    response([
      { status: 'ok', id: 'a' },
      { status: 'ok', id: 'b' },
    ])
  );
  await sendPushToDevice(params);
  expect(state.fetch).toHaveBeenCalledTimes(1);
  expect(state.logError).toHaveBeenCalledWith(
    'Accepted push receipt could not be recorded',
    undefined,
    expect.objectContaining({ notificationId: 'notification' })
  );
  expect(state.tables.notification_queue).toHaveLength(0);
});

it('persists the attempt before calling the provider and records the completed hand-off', async () => {
  state.fetch.mockImplementation(async () => {
    expect(state.tables.push_dispatch_attempts).toHaveLength(1);
    expect(state.tables.push_dispatch_attempts[0]).toMatchObject({
      status: 'started',
      device_count: 2,
    });
    return response([
      { status: 'ok', id: 'a' },
      { status: 'ok', id: 'b' },
    ]);
  });
  await sendPushToDevice(params);
  expect(state.tables.push_dispatch_attempts[0].status).toBe('recorded');
});

it('never contacts Expo if the pre-send journal is unavailable', async () => {
  state.failTable = 'push_dispatch_attempts';
  expect(await sendPushToDevice(params)).toMatchObject({ sent: false });
  expect(state.fetch).not.toHaveBeenCalled();
  expect(state.tables.notification_queue).toHaveLength(1);
});

it('preserves a durable review record when an accepted receipt cannot be saved', async () => {
  state.failTable = 'push_delivery_receipts';
  state.fetch.mockResolvedValue(
    response([
      { status: 'ok', id: 'a' },
      { status: 'ok', id: 'b' },
    ])
  );
  await sendPushToDevice(params);
  expect(state.tables.push_dispatch_attempts[0].status).toBe('needs_review');
});

it('surfaces interrupted attempts and retains unresolved records without resending', async () => {
  const old = new Date(Date.now() - 8 * 86400000).toISOString();
  state.tables.push_dispatch_attempts.push(
    { id: 'interrupted', status: 'started', created_at: old },
    { id: 'active', status: 'started', created_at: new Date().toISOString() },
    { id: 'done', status: 'recorded', completed_at: old },
    { id: 'review', status: 'needs_review', created_at: old }
  );
  expect(await reconcilePushAttempts()).toBe(2);
  expect(state.tables.push_dispatch_attempts.map((row) => row.id)).toEqual([
    'interrupted',
    'active',
    'review',
  ]);
  expect(state.tables.push_dispatch_attempts[0].status).toBe('needs_review');
  expect(state.tables.push_dispatch_attempts[1].status).toBe('started');
  expect(state.fetch).not.toHaveBeenCalled();
});
