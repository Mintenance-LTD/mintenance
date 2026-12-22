import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logger } from '../../utils/logger';
import * as sentry from '../../config/sentry';
import type { QueuedNotification } from './types';

const NOTIFICATION_QUEUE_KEY = '@mintenance/notification_queue';
const LAST_NOTIFICATION_ID_KEY = '@mintenance/last_notification_id';

function addBreadcrumb(
  message: string,
  level: 'info' | 'warning' | 'error' | 'debug',
  data?: Record<string, unknown>
): void {
  const breadcrumbData = data ? { ...data, level } : { level };
  sentry.addBreadcrumb(message, 'notification', breadcrumbData);
}

// Read and drain one snapshot at a time. Do not retain a module-level copy
// of a previous account's alerts after the logout cache purge.
let pendingChange: Promise<void> = Promise.resolve();
let queueGeneration = 0;

function changeQueue<T>(change: () => Promise<T>): Promise<T> {
  const operation = pendingChange.then(change);
  pendingChange = operation.then(
    () => {},
    () => {}
  );
  return operation;
}

async function readQueue(): Promise<QueuedNotification[]> {
  const raw = await AsyncStorage.getItem(NOTIFICATION_QUEUE_KEY);
  const parsed: unknown = raw ? JSON.parse(raw) : [];
  return Array.isArray(parsed) ? parsed : [];
}

export async function queueNotification(
  notification: Notifications.Notification
): Promise<void> {
  const generation = queueGeneration;
  try {
    const queuedNotification: QueuedNotification = {
      id: notification.request.identifier,
      notification,
      receivedAt: new Date().toISOString(),
      processed: false,
    };

    await changeQueue(async () => {
      const existing = await readQueue();
      if (queueGeneration !== generation) return;
      const queue = existing.filter(
        (item) => !item.processed && item.id !== queuedNotification.id
      );
      queue.push(queuedNotification);
      await AsyncStorage.setItem(NOTIFICATION_QUEUE_KEY, JSON.stringify(queue));
    });
    addBreadcrumb('Notification queued', 'info', {
      id: queuedNotification.id,
      type: notification.request.content.data?.type,
    });
  } catch (error) {
    logger.error('Failed to queue notification', error);
  }
}

export async function processQueuedNotifications(
  handleResponseFn?: (
    response: Notifications.NotificationResponse
  ) => Promise<void>
): Promise<void> {
  try {
    const generation = queueGeneration;
    const taps = await changeQueue(async () => {
      const queue = await readQueue();
      if (queueGeneration !== generation) return [];
      const pending = queue.filter((item) => !item.processed);
      addBreadcrumb('Processing notification queue', 'info', {
        queueSize: queue.length,
        unprocessedCount: pending.length,
      });
      // No navigator yet. Keep taps for the next authenticated navigation.
      if (!handleResponseFn) return [];
      if (queue.length) await AsyncStorage.removeItem(NOTIFICATION_QUEUE_KEY);
      return pending;
    });

    for (const tap of taps) {
      if (queueGeneration !== generation) return;
      try {
        await handleResponseFn?.({
          notification: tap.notification,
          actionIdentifier: Notifications.DEFAULT_ACTION_IDENTIFIER,
        });
      } catch (error) {
        logger.error('Failed to process queued notification', error);
      }
    }
    addBreadcrumb('Notification queue processed', 'info', {
      processedCount: taps.length,
    });
  } catch (error) {
    addBreadcrumb('Failed to process notification queue', 'error', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function clearAll(): Promise<void> {
  queueGeneration++;
  // Device restrictions on the badge or tray must never prevent clearing
  // cached response content. The separate registration token is untouched.
  const results = await Promise.allSettled([
    changeQueue(() => AsyncStorage.removeItem(NOTIFICATION_QUEUE_KEY)),
    AsyncStorage.removeItem(LAST_NOTIFICATION_ID_KEY),
    Promise.resolve().then(() =>
      Notifications.clearLastNotificationResponse?.()
    ),
    Promise.resolve().then(() => Notifications.dismissAllNotificationsAsync()),
    Promise.resolve().then(() => Notifications.setBadgeCountAsync(0)),
  ]);
  const failure = results.find((result) => result.status === 'rejected');
  if (failure?.status === 'rejected') {
    logger.error('Failed to clear notifications', failure.reason);
  } else {
    logger.info('All notifications cleared');
  }
}
