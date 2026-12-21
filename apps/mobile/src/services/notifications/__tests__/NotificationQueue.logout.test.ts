import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import {
  clearAll,
  queueNotification,
  processQueuedNotifications,
} from '../NotificationQueue';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));
jest.mock('expo-notifications', () => ({
  dismissAllNotificationsAsync: jest.fn(),
  setBadgeCountAsync: jest.fn(),
  clearLastNotificationResponse: jest.fn(),
}));
jest.mock('../../../config/sentry', () => ({ addBreadcrumb: jest.fn() }));
jest.mock('../../../utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn() },
}));

it('clears prior taps and queue content despite device restrictions, preserving registration', async () => {
  jest
    .mocked(Notifications.dismissAllNotificationsAsync)
    .mockRejectedValueOnce(new Error('Notification tray unavailable'));
  await clearAll();
  expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
  expect(AsyncStorage.removeItem).toHaveBeenCalledWith(
    '@mintenance/notification_queue'
  );
  expect(AsyncStorage.removeItem).toHaveBeenCalledWith(
    '@mintenance/last_notification_id'
  );
  expect(AsyncStorage.removeItem).not.toHaveBeenCalledWith(
    'mintenance.registeredPushToken'
  );
});

it('ignores a queue read which started before sign-out', async () => {
  jest
    .mocked(AsyncStorage.getItem)
    .mockResolvedValueOnce(
      JSON.stringify([{ notification: { request: { identifier: 'old' } } }])
    );
  const navigate = jest.fn();
  const pending = processQueuedNotifications(navigate);
  await clearAll();
  await pending;
  expect(navigate).not.toHaveBeenCalled();
});

it('keeps two different taps and consumes duplicate taps once after navigation becomes ready', async () => {
  let queue: string | null = null;
  jest.mocked(AsyncStorage.getItem).mockImplementation(async () => queue);
  jest.mocked(AsyncStorage.setItem).mockImplementation(async (_key, value) => {
    queue = value;
  });
  jest.mocked(AsyncStorage.removeItem).mockImplementation(async () => {
    queue = null;
  });
  const tap = (id: string) =>
    ({
      request: { identifier: id, content: { data: { type: 'job_assigned' } } },
    }) as Notifications.Notification;
  await Promise.all([
    queueNotification(tap('a')),
    queueNotification(tap('b')),
    queueNotification(tap('b')),
  ]);
  await processQueuedNotifications();
  const navigate = jest.fn();
  await Promise.all([
    processQueuedNotifications(navigate),
    processQueuedNotifications(navigate),
  ]);
  expect(
    navigate.mock.calls.map(
      ([response]) => response.notification.request.identifier
    )
  ).toEqual(['a', 'b']);
});
