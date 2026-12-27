import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import { NotificationService } from '../../NotificationService';
import { alreadyPresented } from '../pushConfig';
import { watchForegroundAlerts } from '../foregroundAlerts';

const mockInfo = jest.fn();
const mockDismiss = jest.fn();
const mockGet = jest.fn();
const mockRead = jest.fn();
const mockNavigate = jest.fn();
const mockPost = jest.fn();
const handler = jest.mocked(Notifications.setNotificationHandler).mock
  .calls[0][0];
const signIn = (userId = 'owner') =>
  NotificationService.setNavigationRef({
    userId,
    isReady: () => true,
    navigate: jest.fn(),
    reset: jest.fn(),
  });
const push = (notificationId?: string, recipientUserId = 'owner') =>
  handler!.handleNotification({
    request: {
      content: {
        data: { recipientUserId, notificationId, type: 'contractor_eta' },
      },
    },
  } as Notifications.Notification);
let mockChange: (state: string) => void;
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  AppState: {
    currentState: 'active',
    addEventListener: (_: string, handler: typeof mockChange) => {
      mockChange = handler;
      return { remove: jest.fn() };
    },
  },
}));
jest.mock('../../../config/sentry', () => ({ addBreadcrumb: jest.fn() }));
jest.mock('../../../utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../NotificationQueue', () => ({
  processQueuedNotifications: jest.fn(),
}));
jest.mock('../../../utils/mobileApiClient', () => ({
  mobileApiClient: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));
jest.mock('../../../components/ui/Toast/ToastManager', () => ({
  toastManager: {
    info: (...args: unknown[]) => mockInfo(...args),
    dismiss: (...args: unknown[]) => mockDismiss(...args),
  },
}));
jest.mock('../../../navigation/navigationRef', () => ({
  safeNavigate: (...args: unknown[]) => mockNavigate(...args),
}));
jest.mock('../../../config/supabase', () => ({
  supabase: {
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        in: () => query,
        gte: () => query,
        order: () => query,
        limit: () => query,
        abortSignal: () => mockRead(),
      };
      return query;
    },
  },
}));

function row(type: string) {
  return {
    id: type,
    type,
    user_id: 'owner',
    title: 'Refund confirmed',
    created_at: new Date().toISOString(),
    metadata: {
      etaMinutes: 3,
      expiresAt: Date.now() + 60000,
      jobId: 'job',
      tripId: 'trip',
    },
  };
}
const prefs = { user_id: 'owner', in_app_enabled: true, disabled_types: [] };
const original = {
  EXPO_PUBLIC_ENVIRONMENT: process.env.EXPO_PUBLIC_ENVIRONMENT,
  EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS:
    process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS,
  EXPO_PUBLIC_STAGING_PUSH_FALLBACK:
    process.env.EXPO_PUBLIC_STAGING_PUSH_FALLBACK,
};
beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_ENVIRONMENT = 'staging';
  process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS = 'true';
  process.env.EXPO_PUBLIC_STAGING_PUSH_FALLBACK = 'true';
  AppState.currentState = 'active';
  signIn();
  mockPost.mockResolvedValue({ success: true });
  mockGet.mockResolvedValue(prefs);
});
afterEach(() => {
  NotificationService.cleanup();
  for (const [key, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  jest.useRealTimers();
});

it('shows only fresh owner alerts, deduplicates by ID and ends with the session', async () => {
  mockRead.mockResolvedValue({
    data: [
      { ...row('payment'), user_id: 'other' },
      {
        ...row('contractor_arrived'),
        created_at: new Date(Date.now() - 150000).toISOString(),
      },
      row('contractor_eta'),
      row('contractor_eta'),
    ],
  });
  const stop = watchForegroundAlerts('owner');
  await jest.advanceTimersByTimeAsync(31000);
  expect(mockInfo).toHaveBeenCalledTimes(1);
  expect(mockInfo.mock.calls[0][0]).toContain('3 minutes');
  const { onPress } = mockInfo.mock.calls[0][2];
  onPress();
  expect(mockNavigate).toHaveBeenCalledWith(
    'Main',
    expect.objectContaining({ screen: 'JobsTab' })
  );
  stop();
  onPress();
  expect(mockNavigate).toHaveBeenCalledTimes(1);
});

it('pauses while inactive and dismisses any private banner on sign out', async () => {
  AppState.currentState = 'background';
  mockRead.mockResolvedValue({ data: [row('payment')] });
  const stop = watchForegroundAlerts('owner');
  await jest.advanceTimersByTimeAsync(16000);
  expect(mockRead).not.toHaveBeenCalled();
  AppState.currentState = 'active';
  mockChange('active');
  await jest.advanceTimersByTimeAsync(1);
  expect(mockInfo.mock.calls[0][0]).toBe('Refund confirmed');
  stop();
  expect(mockDismiss).toHaveBeenCalledWith('inbox-payment');
});

it('does not poll or change native delivery outside staging fallback', async () => {
  process.env.EXPO_PUBLIC_ENVIRONMENT = 'production';
  const stop = watchForegroundAlerts('owner');
  await jest.advanceTimersByTimeAsync(30000);
  stop();
  expect(mockRead).not.toHaveBeenCalled();
  expect((await push('event')).shouldShowBanner).toBe(true);
  expect((await push('event')).shouldShowBanner).toBe(true);
});

it('keeps polling after registration and shows only the latest unshown estimate per trip', async () => {
  await NotificationService.savePushToken('owner', 'ExpoPushToken[synthetic]');
  expect(mockPost).toHaveBeenCalledTimes(1);
  mockRead.mockResolvedValue({
    data: [
      row('contractor_eta'),
      {
        ...row('contractor_eta'),
        id: 'older',
        metadata: { ...row('contractor_eta').metadata, etaMinutes: 10 },
      },
      row('contractor_en_route'),
      {
        ...row('contractor_en_route'),
        id: 'other-trip',
        metadata: { tripId: 'second' },
      },
    ],
  });
  const stop = watchForegroundAlerts('owner');
  await jest.advanceTimersByTimeAsync(31000);
  expect(mockRead).toHaveBeenCalledTimes(3);
  expect(mockInfo).toHaveBeenCalledTimes(2);
  expect(mockInfo.mock.calls[0][0]).toContain('3 minutes');
  expect(mockInfo.mock.calls[1][2].id).toBe('inbox-other-trip');
  expect(await push('contractor_eta')).toMatchObject({
    shouldShowBanner: false,
    shouldPlaySound: false,
    shouldShowList: false,
  });
  expect((await push('new-id')).shouldShowBanner).toBe(true);
  expect((await push('older')).shouldShowBanner).toBe(true);
  stop();
});

it('suppresses an inbox duplicate if native delivery wins during the preferences request', async () => {
  mockRead.mockResolvedValue({ data: [row('contractor_eta')] });
  const native = jest.fn();
  mockGet.mockImplementationOnce(async () => {
    native((await push('contractor_eta')).shouldShowBanner);
    return prefs;
  });
  const stop = watchForegroundAlerts('owner');
  await jest.advanceTimersByTimeAsync(31000);
  expect(native).toHaveBeenCalledWith(true);
  expect(mockInfo).not.toHaveBeenCalled();
  expect((await push('contractor_eta')).shouldShowBanner).toBe(false);
  stop();
});

it('ignores inactive, missing-ID and mismatched recipient events for deduplication', async () => {
  AppState.currentState = 'background';
  await push('inactive');
  AppState.currentState = 'active';
  expect((await push('inactive')).shouldShowBanner).toBe(true);
  expect((await push('event', 'other')).shouldShowBanner).toBe(false);
  expect((await push('event')).shouldShowBanner).toBe(true);
  expect((await push()).shouldShowBanner).toBe(true);
  expect((await push()).shouldShowBanner).toBe(true);
});

it('bounds presentation memory and clears it on a session change', async () => {
  await push('old');
  for (let i = 0; i < 128; i++) await push('event-' + i);
  expect(alreadyPresented('owner', 'old')).toBe(false);
  expect(alreadyPresented('owner', 'event-127')).toBe(true);
  expect(alreadyPresented('other', 'event-127')).toBe(false);
  await jest.advanceTimersByTimeAsync(120001);
  expect((await push('event-127')).shouldShowBanner).toBe(true);
  NotificationService.cleanup();
  signIn();
  expect((await push('event-127')).shouldShowBanner).toBe(true);
});

it.each([
  { ...prefs, in_app_enabled: false },
  { ...prefs, disabled_types: ['contractor_eta'] },
  { ...prefs, user_id: 'other' },
])('respects disabled or unrelated preferences', async (preferences) => {
  mockRead.mockResolvedValue({ data: [row('contractor_eta')] });
  mockGet.mockResolvedValue(preferences);
  const stop = watchForegroundAlerts('owner');
  await jest.advanceTimersByTimeAsync(16000);
  expect(mockInfo).not.toHaveBeenCalled();
  expect((await push('contractor_eta')).shouldShowBanner).toBe(true);
  stop();
});
