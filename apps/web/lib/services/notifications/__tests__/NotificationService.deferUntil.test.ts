// globals: true in vitest.config — do not import from 'vitest' directly (breaks in v4)

const {
  mockFrom,
  mockLoadPreferences,
  mockShouldSendImmediately,
  mockQueueNotification,
  mockSendPush,
} = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockLoadPreferences: vi.fn(),
  mockShouldSendImmediately: vi.fn(),
  mockQueueNotification: vi.fn(),
  mockSendPush: vi.fn(),
}));

function buildInsertChain(id = 'notif-1') {
  const chain: Record<string, any> = {};
  chain.insert = vi.fn().mockReturnValue(chain);
  chain.select = vi.fn().mockReturnValue(chain);
  chain.single = vi.fn().mockResolvedValue({ data: { id }, error: null });
  return chain;
}

vi.mock('@/lib/api/supabaseServer', () => ({
  serverSupabase: { from: mockFrom },
}));

vi.mock('@mintenance/shared', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Real resolver logic for isAlwaysOnType; stub the DB-backed loader.
vi.mock('../NotificationPreferenceResolver', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../NotificationPreferenceResolver')>();
  return { ...actual, loadPreferences: mockLoadPreferences };
});

vi.mock('../../agents/NotificationAgent', () => ({
  NotificationAgent: {
    shouldSendImmediately: mockShouldSendImmediately,
    queueNotification: mockQueueNotification,
    getNotificationPriority: vi.fn().mockReturnValue('normal'),
  },
}));

vi.mock('../NotificationPushDispatcher', () => ({
  sendPushToDevice: mockSendPush,
}));

import { NotificationService } from '../NotificationService';
import { NotificationPreferencesUnavailableError } from '../NotificationPreferenceResolver';

const PERMISSIVE_PREFS = {
  user_id: 'u-1',
  push_enabled: true,
  email_enabled: true,
  in_app_enabled: true,
  sms_enabled: true,
  disabled_types: [],
  quiet_hours_start: null,
  quiet_hours_end: null,
  timezone: 'UTC',
};

function baseParams(overrides?: Record<string, unknown>) {
  return {
    userId: 'u-1',
    type: 'job_nearby',
    title: 'New Job Near You',
    message: 'msg',
    metadata: { jobId: 'job-1' },
    ...overrides,
  };
}

describe('NotificationService.createNotification — deferUntil', () => {
  beforeEach(() => {
    mockLoadPreferences.mockResolvedValue(PERMISSIVE_PREFS);
    mockShouldSendImmediately.mockResolvedValue({ immediate: true });
    mockQueueNotification.mockResolvedValue('queue-1');
    mockFrom.mockReturnValue(buildInsertChain());
  });

  it('queues rather than sending with defaults when preference lookup fails', async () => {
    mockLoadPreferences.mockRejectedValueOnce(
      new NotificationPreferencesUnavailableError()
    );
    const before = Date.now();
    expect(await NotificationService.createNotification(baseParams())).toBe(
      'queue-1'
    );
    expect(mockQueueNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u-1' })
    );
    expect(
      mockQueueNotification.mock.calls.at(-1)?.[0].scheduledFor.getTime()
    ).toBeGreaterThanOrEqual(before + 5 * 60_000);
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it('awaits push dispatch or retry persistence before returning from immediate delivery', async () => {
    let finish!: () => void;
    let started!: () => void;
    const dispatchStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    mockSendPush.mockImplementationOnce(() => {
      started();
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    });
    let returned = false;
    const pending = NotificationService.createNotification(
      baseParams({ type: 'payment' })
    ).then(() => {
      returned = true;
    });
    await dispatchStarted;
    expect(returned).toBe(false);
    finish();
    await pending;
    expect(returned).toBe(true);
  });

  it('surfaces insert failures to durable callers and does not push an unpersisted alert', async () => {
    const chain = buildInsertChain();
    chain.single.mockResolvedValue({
      data: null,
      error: { message: 'type too long' },
    });
    mockFrom.mockReturnValue(chain);
    await expect(
      NotificationService.createNotification(baseParams({ throwOnError: true }))
    ).rejects.toThrow('notification_insert_failed');
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it('distinguishes a muted notification from a failed write for durable callers', async () => {
    mockLoadPreferences.mockResolvedValue({
      ...PERMISSIVE_PREFS,
      disabled_types: ['job_nearby'],
    });
    expect(
      await NotificationService.createNotification(
        baseParams({ throwOnError: true })
      )
    ).toBeNull();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('durably queues push-only delivery instead of reporting it as preference suppression', async () => {
    mockLoadPreferences.mockResolvedValue({
      ...PERMISSIVE_PREFS,
      in_app_enabled: false,
    });
    expect(
      await NotificationService.createNotification(
        baseParams({ throwOnError: true })
      )
    ).toBe('queue-1');
    expect(mockQueueNotification).toHaveBeenCalled();
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it('surfaces a failed deferred enqueue to durable callers', async () => {
    mockShouldSendImmediately.mockResolvedValue({ immediate: false });
    mockQueueNotification.mockResolvedValue(null);
    await expect(
      NotificationService.createNotification(baseParams({ throwOnError: true }))
    ).rejects.toThrow('notification_enqueue_failed');
  });

  it('queues instead of firing when deferUntil is in the future', async () => {
    const deferUntil = new Date(Date.now() + 60 * 60 * 1000);

    const id = await NotificationService.createNotification(
      baseParams({ deferUntil })
    );

    expect(id).toBe('queue-1');
    expect(mockQueueNotification).toHaveBeenCalledWith(
      expect.objectContaining({ scheduledFor: deferUntil })
    );
    expect(mockFrom).not.toHaveBeenCalled(); // no immediate in-app row
    expect(mockSendPush).not.toHaveBeenCalled(); // no immediate push
  });

  it('ignores deferUntil for ALWAYS_ON types (payment fires now)', async () => {
    const deferUntil = new Date(Date.now() + 60 * 60 * 1000);

    const id = await NotificationService.createNotification(
      baseParams({ type: 'payment', deferUntil })
    );

    expect(id).toBe('notif-1');
    expect(mockQueueNotification).not.toHaveBeenCalled();
    expect(mockSendPush).toHaveBeenCalled();
  });

  it.each(['payment', 'payment_received', 'contractor_en_route'])(
    'delivers %s during quiet hours without a learned delay',
    async (type) => {
      vi.useFakeTimers();
      try {
        vi.setSystemTime(new Date('2026-11-23T23:00:00Z'));
        mockLoadPreferences.mockResolvedValue({
          ...PERMISSIVE_PREFS,
          quiet_hours_start: '22:00:00',
          quiet_hours_end: '07:00:00',
          disabled_types: [type],
        });
        mockShouldSendImmediately.mockResolvedValue({ immediate: false });
        await NotificationService.createNotification(baseParams({ type }));
        expect(mockShouldSendImmediately).not.toHaveBeenCalled();
        expect(mockQueueNotification).not.toHaveBeenCalled();
        expect(mockSendPush).toHaveBeenCalledOnce();
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('still respects push opt-out for time-critical alerts', async () => {
    mockLoadPreferences.mockResolvedValue({
      ...PERMISSIVE_PREFS,
      push_enabled: false,
    });
    const id = await NotificationService.createNotification(
      baseParams({ type: 'contractor_en_route' })
    );
    expect(id).toBe('notif-1');
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it('ignores a deferUntil in the past (fires immediately)', async () => {
    const deferUntil = new Date(Date.now() - 60 * 1000);

    const id = await NotificationService.createNotification(
      baseParams({ deferUntil })
    );

    expect(id).toBe('notif-1');
    expect(mockQueueNotification).not.toHaveBeenCalled();
  });

  it('without deferUntil behaves exactly as before (immediate path)', async () => {
    const id = await NotificationService.createNotification(baseParams());

    expect(id).toBe('notif-1');
    expect(mockQueueNotification).not.toHaveBeenCalled();
    expect(mockSendPush).toHaveBeenCalled();
  });

  it('keeps the LATER of quiet-hours end vs deferUntil', async () => {
    // Quiet hours active for another 2h; deferUntil is 3h out — the
    // contractor's window start must win (never deliver early).
    const in2h = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const in3h = new Date(Date.now() + 3 * 60 * 60 * 1000);
    mockShouldSendImmediately.mockResolvedValue({
      immediate: false,
      scheduledFor: in2h,
      reason: 'engagement-timing',
    });

    await NotificationService.createNotification(
      baseParams({ deferUntil: in3h })
    );

    expect(mockQueueNotification).toHaveBeenCalledWith(
      expect.objectContaining({ scheduledFor: in3h })
    );
  });
});

describe('durable scheduled notifications', () => {
  it('inserts a fixed ID without resetting an existing delivery on retry', async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    mockFrom.mockReturnValue({ upsert });
    const at = new Date('2030-01-01T10:00:00Z');
    await NotificationService.enqueueScheduled({
      id: 'stable',
      userId: 'u',
      type: 'system',
      title: 'Call',
      message: 'Reminder',
      scheduledFor: at,
    });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'stable',
        scheduled_for: at.toISOString(),
        status: 'pending',
      }),
      { onConflict: 'id', ignoreDuplicates: true }
    );
  });
  it('does not silently discard a failed scheduled write', async () => {
    mockFrom.mockReturnValue({
      upsert: vi.fn().mockResolvedValue({ error: { message: 'unavailable' } }),
    });
    await expect(
      NotificationService.enqueueScheduled({
        id: 'stable',
        userId: 'u',
        type: 'system',
        title: 'Call',
        message: 'Reminder',
        scheduledFor: new Date(),
      })
    ).rejects.toThrow('Could not save scheduled notification');
  });
});
