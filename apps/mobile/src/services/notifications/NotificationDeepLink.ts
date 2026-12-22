import * as Notifications from 'expo-notifications';
import { logger } from '../../utils/logger';
import * as sentry from '../../config/sentry';
import { routeForNotification } from './notificationRoutingTable';
import type {
  NotificationData,
  NotificationDeepLinkData,
  DeepLinkParams,
  NavigationRef,
} from './types';

function addBreadcrumb(
  message: string,
  level: 'info' | 'warning' | 'error' | 'debug',
  data?: Record<string, unknown>
): void {
  const breadcrumbData = data ? { ...data, level } : { level };
  sentry.addBreadcrumb(message, 'notification', breadcrumbData);
}

/**
 * 2026-04-30 audit P1: delegates to the shared routing table so OS-tap
 * navigation matches the in-app inbox tap exactly. Previously this
 * file owned its own switch statement that disagreed with
 * `notificationNavigation.ts` on bid_received and meeting_scheduled.
 *
 * 2026-04-30 audit P1 follow-up: `routeForNotification` is now
 * total — it returns the in-app inbox fallback for unknown types
 * rather than `null`. We log the fallback for diagnosability but
 * still always navigate, matching the documented contract.
 */
function getDeepLinkParams(
  type: NotificationData['type'] | undefined,
  data: unknown
): DeepLinkParams {
  const route = routeForNotification(type, data);
  if (route.screen === 'Modal' && route.params?.screen === 'Notifications') {
    logger.warn('Routing notification to inbox fallback', { type });
  }
  return route as DeepLinkParams;
}

async function waitForNavigation(
  navigationRef: NavigationRef,
  timeoutMs: number = 3000
): Promise<boolean> {
  const startTime = Date.now();
  while (Date.now() - startTime < timeoutMs) {
    if (navigationRef?.isReady()) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

// Cold-start recovery and Expo's response listener may deliver the same tap.
const lastTap = new WeakMap<NonNullable<NavigationRef>, string>();

function consumeResponse(response: Notifications.NotificationResponse) {
  try {
    const last = Notifications.getLastNotificationResponse?.();
    if (
      last?.notification.request.identifier ===
        response.notification.request.identifier &&
      last.notification.date === response.notification.date &&
      last.actionIdentifier === response.actionIdentifier
    ) {
      Notifications.clearLastNotificationResponse();
    }
  } catch {
    logger.warn('Could not clear the handled notification response');
  }
}

export async function handleNotificationResponse(
  response: Notifications.NotificationResponse,
  navigationRef: NavigationRef,
  queueNotificationFn: (
    notification: Notifications.Notification
  ) => Promise<void>,
  markAsReadFn: (id: string) => Promise<void>
): Promise<void> {
  // Expo Android also serializes ordinary activity extras into a response
  // with no google.message_id. They are not taps. Never navigate, enqueue
  // or mark anything read from these synthetic launch events.
  const request = response?.notification?.request;
  if (
    typeof request?.identifier !== 'string' ||
    !request.identifier.trim() ||
    !request.content
  ) {
    return;
  }
  const data = request.content.data as NotificationDeepLinkData | undefined;
  const type = data?.type;
  const actionIdentifier = response.actionIdentifier;

  logger.info('Processing notification tap', { type });

  if (!navigationRef) {
    logger.warn(
      'Navigation not ready, queuing notification for later processing'
    );
    await queueNotificationFn(response.notification);
    return;
  }

  if (navigationRef.isCurrent?.() === false) return;
  if (data?.recipientUserId && data.recipientUserId !== navigationRef.userId) {
    // A shared phone may still have a previous account's notification.
    consumeResponse(response);
    return;
  }
  if (!navigationRef.isReady()) {
    const ready = await waitForNavigation(navigationRef);
    if (navigationRef.isCurrent?.() === false) return;
    if (!ready) {
      await queueNotificationFn(response.notification);
      return;
    }
  }
  const tap = JSON.stringify([
    request.identifier,
    response.notification.date,
    actionIdentifier,
  ]);
  if (lastTap.get(navigationRef) === tap) return;

  const deepLinkParams = getDeepLinkParams(type, data);

  try {
    navigationRef.navigate(deepLinkParams.screen, deepLinkParams.params);
    lastTap.set(navigationRef, tap);
    consumeResponse(response);
    // A slow or offline read receipt must never block opening the job or chat.
    const id = data?.notificationId ?? data?.notification_id;
    if (typeof id === 'string' && id) {
      await markAsReadFn(id).catch((error) => {
        logger.error('Failed to mark notification as read', error);
      });
    }
    logger.info('Navigated to screen', { screen: deepLinkParams.screen });
    addBreadcrumb('Notification response handled', 'info', {
      type,
      actionIdentifier,
      navigatedTo: deepLinkParams.screen,
    });
  } catch (error) {
    logger.error('Navigation failed', error);
  }
}

export async function processLastNotificationResponse(
  navigationRef: NavigationRef,
  queueNotificationFn: (
    notification: Notifications.Notification
  ) => Promise<void>,
  markAsReadFn: (id: string) => Promise<void>
): Promise<void> {
  try {
    const response = await Notifications.getLastNotificationResponseAsync();
    if (response) {
      await handleNotificationResponse(
        response,
        navigationRef,
        queueNotificationFn,
        markAsReadFn
      );
    }
  } catch (error) {
    logger.error('Failed to process last notification response', error);
  }
}
