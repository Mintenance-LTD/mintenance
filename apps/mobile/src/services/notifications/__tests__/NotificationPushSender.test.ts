/**
 * NotificationPushSender — lifecycle-critical push plumbing.
 *
 * Audit P1.5 (2026-05-10): none of the push-token / push-send mobile
 * files had unit tests, yet they sit on the chronic `user_push_tokens = 0`
 * production P0 and the 2026-04-21 cross-user-push-phishing security fix.
 * These tests pin:
 *   - savePushToken posts the EXACT endpoint + payload the server zod
 *     schema expects (`/api/user/push-token`, `{ pushToken, platform }`),
 *     derives platform from Platform.OS, and rethrows on failure so the
 *     retry hook can react.
 *   - sendPushNotification routes through the server endpoint (never
 *     touches another user's token), no-ops on missing userId, and
 *     swallows a 403 ("no business relationship") as a warning, not a throw.
 *   - sendBulkNotification no-ops on an empty list and fans out per recipient.
 *   - initializePushNotifications honours promptIfUndetermined=false (never
 *     burns the iOS one-shot dialog) and the non-physical-device guard.
 */

import {
  savePushToken,
  unregisterDevicePushToken,
  sendPushNotification,
  sendBulkNotification,
  initializePushNotifications,
} from '../NotificationPushSender';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  clearStagingPushRegistration,
  needsForegroundFallback,
  setStagingPushRegistration,
  supportsForegroundFallback,
} from '../pushConfig';

const mockDelete = jest.fn();
const mockDismiss = jest.fn();
const mockPost = jest.fn();
const mockGet = jest.fn();
const mockPatch = jest.fn();
jest.mock('../../../utils/mobileApiClient', () => ({
  __esModule: true,
  mobileApiClient: {
    delete: (...args: unknown[]) => mockDelete(...args),
    post: (...args: unknown[]) => mockPost(...args),
    get: (...args: unknown[]) => mockGet(...args),
    patch: (...args: unknown[]) => mockPatch(...args),
  },
}));

jest.mock('../../../config/sentry', () => ({
  __esModule: true,
  addBreadcrumb: jest.fn(),
  captureException: jest.fn(),
}));

const mockGetPermissionsAsync = jest.fn();
const mockRequestPermissionsAsync = jest.fn();
const mockGetExpoPushTokenAsync = jest.fn();
const mockGetDevicePushTokenAsync = jest.fn();
const mockSetNotificationChannelAsync = jest.fn();
it('does not request permission, Expo tokens or save a token with push explicitly disabled', async () => {
  const original = process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS;
  process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS = 'false';
  try {
    expect(
      await initializePushNotifications(true, { promptIfUndetermined: true })
    ).toBeNull();
    await savePushToken('owner', 'token');
    expect(mockGetPermissionsAsync).not.toHaveBeenCalled();
    expect(mockRequestPermissionsAsync).not.toHaveBeenCalled();
    expect(mockGetExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
  } finally {
    if (original === undefined)
      delete process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS;
    else process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS = original;
  }
});
jest.mock('expo-notifications', () => ({
  __esModule: true,
  dismissAllNotificationsAsync: () => mockDismiss(),
  getPermissionsAsync: (...a: unknown[]) => mockGetPermissionsAsync(...a),
  requestPermissionsAsync: (...a: unknown[]) =>
    mockRequestPermissionsAsync(...a),
  getExpoPushTokenAsync: (...a: unknown[]) => mockGetExpoPushTokenAsync(...a),
  getDevicePushTokenAsync: (...a: unknown[]) =>
    mockGetDevicePushTokenAsync(...a),
  setNotificationChannelAsync: (...a: unknown[]) =>
    mockSetNotificationChannelAsync(...a),
  AndroidImportance: { MAX: 'max', HIGH: 'high', DEFAULT: 'default' },
}));

jest.mock('expo-device', () => ({
  __esModule: true,
  isDevice: true,
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { eas: { projectId: 'test-project' } } } },
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockPost.mockResolvedValue({ success: true, notificationId: 'n1' });
  mockGetPermissionsAsync.mockResolvedValue({ status: 'granted' });
  mockRequestPermissionsAsync.mockResolvedValue({ status: 'granted' });
  mockGetExpoPushTokenAsync.mockResolvedValue({
    data: 'ExponentPushToken[abc]',
  });
});

describe('savePushToken', () => {
  it('only suspends staging foreground banners for the owner of a successfully registered token', async () => {
    const original = {
      EXPO_PUBLIC_ENVIRONMENT: process.env.EXPO_PUBLIC_ENVIRONMENT,
      EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS:
        process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS,
      EXPO_PUBLIC_STAGING_PUSH_FALLBACK:
        process.env.EXPO_PUBLIC_STAGING_PUSH_FALLBACK,
    };
    process.env.EXPO_PUBLIC_ENVIRONMENT = 'staging';
    process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS = 'true';
    process.env.EXPO_PUBLIC_STAGING_PUSH_FALLBACK = 'true';
    try {
      expect(supportsForegroundFallback()).toBe(true);
      expect(needsForegroundFallback('owner')).toBe(true);
      mockPost.mockRejectedValueOnce(new Error('unavailable'));
      await expect(savePushToken('owner', 'staging-token')).rejects.toThrow(
        'unavailable'
      );
      expect(needsForegroundFallback('owner')).toBe(true);
      await savePushToken('owner', 'staging-token');
      expect(mockPost).toHaveBeenLastCalledWith(
        '/api/user/push-token',
        expect.any(Object),
        { expectedUserId: 'owner' }
      );
      expect(needsForegroundFallback('owner')).toBe(false);
      expect(needsForegroundFallback('second')).toBe(true);
      setStagingPushRegistration('owner', false);
      expect(needsForegroundFallback('owner')).toBe(true);
      process.env.EXPO_PUBLIC_ENVIRONMENT = 'production';
      expect(supportsForegroundFallback()).toBe(false);
      expect(needsForegroundFallback('owner')).toBe(false);
    } finally {
      clearStagingPushRegistration();
      for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
  it('POSTs the canonical endpoint + payload with platform from Platform.OS', async () => {
    await savePushToken('user-1', 'ExponentPushToken[abc]');

    expect(mockPost).toHaveBeenCalledWith('/api/user/push-token', {
      pushToken: 'ExponentPushToken[abc]',
      platform: 'ios', // RN mock defaults Platform.OS = 'ios'
    });
  });

  it('rethrows when the POST fails (so the retry hook can react)', async () => {
    mockPost.mockRejectedValueOnce(new Error('network 5xx'));
    await expect(savePushToken('user-1', 'tok')).rejects.toThrow('network 5xx');
  });
});

describe('sendPushNotification', () => {
  it('no-ops (no server call) when userId is missing', async () => {
    await sendPushNotification('', 'Title', 'Body');
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('routes through the server send endpoint with the recipient id', async () => {
    await sendPushNotification('recipient-9', 'Hi', 'You have a new bid', {
      jobId: 'job-1',
    });

    expect(mockPost).toHaveBeenCalledWith('/api/notifications/send', {
      recipientId: 'recipient-9',
      type: 'system',
      title: 'Hi',
      body: 'You have a new bid',
      data: { jobId: 'job-1' },
    });
  });

  it('swallows a 403 (no business relationship) without throwing', async () => {
    mockPost.mockRejectedValueOnce(new Error('Request failed with status 403'));
    await expect(
      sendPushNotification('stranger', 'x', 'y')
    ).resolves.toBeUndefined();
  });

  it('swallows non-403 server errors without throwing', async () => {
    mockPost.mockRejectedValueOnce(new Error('500 boom'));
    await expect(
      sendPushNotification('recipient-9', 'x', 'y')
    ).resolves.toBeUndefined();
  });

  it('returns early when the recipient suppressed the push (no throw)', async () => {
    mockPost.mockResolvedValueOnce({ suppressed: true, notificationId: null });
    await expect(
      sendPushNotification('recipient-9', 'x', 'y')
    ).resolves.toBeUndefined();
    expect(mockPost).toHaveBeenCalledTimes(1);
  });
});

describe('sendBulkNotification', () => {
  it('no-ops on an empty recipient list', async () => {
    await sendBulkNotification([], 'Title', 'Body');
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('dispatches once per recipient', async () => {
    await sendBulkNotification(['a', 'b', 'c'], 'Title', 'Body');
    expect(mockPost).toHaveBeenCalledTimes(3);
    expect(mockPost).toHaveBeenCalledWith(
      '/api/notifications/send',
      expect.objectContaining({ recipientId: 'a' })
    );
  });
});

describe('initializePushNotifications', () => {
  it('registers an Android emulator and creates channels before permission', async () => {
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: 'android',
    });
    mockGetDevicePushTokenAsync.mockResolvedValue({
      type: 'android',
      data: 'synthetic-fcm',
    });
    mockGetPermissionsAsync.mockResolvedValueOnce({ status: 'undetermined' });
    try {
      await expect(
        initializePushNotifications(false, { promptIfUndetermined: true })
      ).resolves.toBe('ExponentPushToken[abc]');
      expect(
        mockSetNotificationChannelAsync.mock.invocationCallOrder[0]
      ).toBeLessThan(mockRequestPermissionsAsync.mock.invocationCallOrder[0]);
      expect(mockGetDevicePushTokenAsync).toHaveBeenCalledTimes(1);
      expect(mockGetExpoPushTokenAsync).toHaveBeenCalledWith({
        projectId: 'test-project',
        devicePushToken: { type: 'android', data: 'synthetic-fcm' },
      });
      expect(
        mockSetNotificationChannelAsync.mock.calls.map(([id]) => id)
      ).toEqual([
        'default',
        'job-updates',
        'bid-notifications',
        'meeting-reminders',
        'messages',
        'payments',
      ]);
    } finally {
      Object.defineProperty(Platform, 'OS', {
        configurable: true,
        value: original,
      });
    }
  });
  it('returns null on a non-physical device without requesting permission', async () => {
    const token = await initializePushNotifications(false);
    expect(token).toBeNull();
    expect(mockGetPermissionsAsync).not.toHaveBeenCalled();
    expect(mockRequestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('never prompts the OS dialog when promptIfUndetermined is false', async () => {
    mockGetPermissionsAsync.mockResolvedValueOnce({ status: 'undetermined' });
    const token = await initializePushNotifications(true, {
      promptIfUndetermined: false,
    });
    expect(token).toBeNull();
    expect(mockRequestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('prompts and returns the token when explicitly allowed and granted', async () => {
    mockGetPermissionsAsync.mockResolvedValueOnce({ status: 'undetermined' });
    mockRequestPermissionsAsync.mockResolvedValueOnce({ status: 'granted' });
    const token = await initializePushNotifications(true, {
      promptIfUndetermined: true,
    });
    expect(mockRequestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(token).toBe('ExponentPushToken[abc]');
  });

  it('returns the token without prompting when permission is already granted', async () => {
    mockGetPermissionsAsync.mockResolvedValueOnce({ status: 'granted' });
    const token = await initializePushNotifications(true);
    expect(mockRequestPermissionsAsync).not.toHaveBeenCalled();
    expect(token).toBe('ExponentPushToken[abc]');
  });

  it('returns null when the user denies at the OS prompt', async () => {
    mockGetPermissionsAsync.mockResolvedValueOnce({ status: 'undetermined' });
    mockRequestPermissionsAsync.mockResolvedValueOnce({ status: 'denied' });
    const token = await initializePushNotifications(true, {
      promptIfUndetermined: true,
    });
    expect(token).toBeNull();
  });
});

it('unregisters the saved device token before dismissing account notifications', async () => {
  (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(
    'ExponentPushToken[abc]'
  );
  mockDelete.mockResolvedValueOnce({ success: true });
  await unregisterDevicePushToken();
  expect(mockDelete).toHaveBeenCalledWith('/api/user/push-token', {
    body: JSON.stringify({ pushToken: 'ExponentPushToken[abc]' }),
  });
  expect(AsyncStorage.removeItem).toHaveBeenCalledWith(
    'mintenance.registeredPushToken'
  );
  expect(mockDismiss).toHaveBeenCalled();
});

it('dismisses visible account alerts even if unregister fails offline, retaining the token for retry', async () => {
  (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(
    'ExponentPushToken[abc]'
  );
  mockDelete.mockRejectedValueOnce(new Error('offline'));
  await expect(unregisterDevicePushToken()).rejects.toThrow('offline');
  expect(mockDismiss).toHaveBeenCalled();
  expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
});

it('exchanges a native rotation event without fetching a second native token', async () => {
  const devicePushToken = { type: 'android' as const, data: 'native-new' };
  await initializePushNotifications(true, { devicePushToken });
  expect(mockGetDevicePushTokenAsync).not.toHaveBeenCalled();
  expect(mockRequestPermissionsAsync).not.toHaveBeenCalled();
  expect(mockGetExpoPushTokenAsync).toHaveBeenCalledWith({
    projectId: 'test-project',
    devicePushToken,
  });
});

it('coalesces duplicate writes but always reassigns a shared phone between accounts', async () => {
  const token = 'ExpoPushToken[shared]';
  await Promise.all([
    savePushToken('owner', token),
    savePushToken('owner', token),
  ]);
  expect(mockPost).toHaveBeenCalledTimes(1);
  await savePushToken('contractor', token);
  await savePushToken('owner', token);
  expect(mockPost).toHaveBeenCalledTimes(3);
});

it('waits for an in-flight save before unregistering and allows the next login', async () => {
  let finish!: () => void;
  const stored = new Promise<void>((resolve) => {
    finish = resolve;
  });
  mockPost.mockReturnValueOnce(stored);
  const token = 'ExpoPushToken[overlap]';
  const save = savePushToken('owner', token);
  await Promise.resolve();
  expect(mockPost).toHaveBeenCalledTimes(1);
  (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(token);
  const logout = unregisterDevicePushToken();
  await savePushToken('owner', token);
  expect(mockDelete).not.toHaveBeenCalled();
  finish();
  await Promise.all([save, logout]);
  expect(mockDelete).toHaveBeenCalledWith('/api/user/push-token', {
    body: JSON.stringify({ pushToken: token }),
  });
  await savePushToken('owner', token);
  expect(mockPost).toHaveBeenCalledTimes(2);
});

it('drops an Expo token resolved after logout', async () => {
  let finish!: (value: { data: string }) => void;
  mockGetExpoPushTokenAsync.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  const stale = initializePushNotifications(true);
  await Promise.resolve();
  expect(mockGetExpoPushTokenAsync).toHaveBeenCalled();
  await unregisterDevicePushToken();
  finish({ data: 'ExpoPushToken[old]' });
  await expect(stale).resolves.toBeNull();
});
