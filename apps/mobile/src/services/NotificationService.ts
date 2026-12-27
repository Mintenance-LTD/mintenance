import * as Notifications from 'expo-notifications';
import { AppState } from 'react-native';
import {
  alreadyPresented,
  clearPresentations,
  recordPresentation,
  supportsForegroundFallback,
} from './notifications/pushConfig';
import { supabase } from '../config/supabase';
import { logger } from '../utils/logger';
import * as sentry from '../config/sentry';
import * as notificationCrud from './notifications/NotificationCRUD';

import type { NotificationData, NavigationRef } from './notifications/types';

import {
  getNotificationPreferences,
  updateNotificationPreferences,
} from './notifications/NotificationPreferencesManager';

import {
  handleNotificationResponse as deepLinkHandleResponse,
  processLastNotificationResponse as deepLinkProcessLast,
} from './notifications/NotificationDeepLink';

import {
  queueNotification,
  processQueuedNotifications,
  clearAll as clearNotificationQueue,
} from './notifications/NotificationQueue';

import {
  initializePushNotifications,
  type PushInitializationOptions,
  savePushToken,
  sendPushNotification,
  sendBulkNotification,
} from './notifications/NotificationPushSender';

// Re-export types for backwards compatibility
export type { NotificationData };

// The native notification service handles delivery when the app is closed.
Notifications.setNotificationHandler({
  handleNotification: async (
    notification
  ): Promise<Notifications.NotificationBehavior> => {
    const data = notification.request.content.data;
    const activeFallback =
      supportsForegroundFallback() && AppState.currentState === 'active';
    if (
      (data?.recipientUserId &&
        !NotificationService.isCurrentRecipient(data.recipientUserId)) ||
      (activeFallback &&
        alreadyPresented(data?.recipientUserId, data?.notificationId))
    ) {
      return {
        shouldShowAlert: false,
        shouldShowBanner: false,
        shouldShowList: false,
        shouldPlaySound: false,
        shouldSetBadge: false,
      };
    }
    if (activeFallback)
      recordPresentation(data?.recipientUserId, data?.notificationId);
    const type = data?.type as NotificationData['type'] | undefined;
    const priority = data?.priority || 'normal';

    const shouldShowAlert = true;
    const shouldPlaySound = priority !== 'low';
    const shouldSetBadge = true;

    logger.info('Handling notification in foreground', {
      type,
      priority,
      shouldShowAlert,
      shouldPlaySound,
    });

    return {
      shouldShowAlert,
      shouldPlaySound,
      shouldSetBadge,
      shouldShowBanner: true,
      shouldShowList: true,
      ...(shouldPlaySound && {
        priority: Notifications.AndroidNotificationPriority?.HIGH,
      }),
    };
  },
});

export class NotificationService {
  private static navigationRef: NavigationRef = null;
  private static receivedListener: Notifications.Subscription | null = null;
  private static responseListener: Notifications.Subscription | null = null;
  private static isInitialized: boolean = false;
  private static deviceOverride: boolean | null = null;

  static isCurrentRecipient(recipientUserId: unknown): boolean {
    return this.navigationRef?.userId === recipientUserId;
  }

  private static addBreadcrumb(
    message: string,
    level: 'info' | 'warning' | 'error' | 'debug',
    data?: Record<string, unknown>
  ): void {
    const breadcrumbData = data ? { ...data, level } : { level };
    sentry.addBreadcrumb(message, 'notification', breadcrumbData);
  }

  /**
   * Fetch (or refresh) this device's Expo push token.
   *
   * @param options.promptIfUndetermined - when true AND the current iOS
   *   permission is 'undetermined', show the system dialog. Only an explicit
   *   action in the setup checklist or permission modal may pass true.
   */
  static async initialize(
    options: PushInitializationOptions = {}
  ): Promise<string | null> {
    return initializePushNotifications(this.deviceOverride, options);
  }

  static savePushToken = savePushToken;
  static sendPushNotification = sendPushNotification;
  static sendBulkNotification = sendBulkNotification;

  static async scheduleNotification(
    title: string,
    body: string,
    trigger: Notifications.NotificationTriggerInput,
    data?: unknown
  ): Promise<string> {
    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          data: data as Record<string, unknown> | undefined,
          sound: 'default',
        },
        trigger,
      });
      this.addBreadcrumb('Notification scheduled', 'info', { id, title });
      return id;
    } catch (error) {
      logger.error('Failed to schedule notification', error);
      throw error;
    }
  }

  /** Alias for scheduleNotification (backward compat). */
  static scheduleLocalNotification = this.scheduleNotification;

  static async cancelNotification(notificationId: string): Promise<void> {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
    this.addBreadcrumb('Notification cancelled', 'info', {
      id: notificationId,
    });
  }

  /** Alias for cancelNotification (backward compat). */
  static cancelScheduledNotification = this.cancelNotification;

  static getNotificationPreferences = getNotificationPreferences;
  static updateNotificationPreferences = updateNotificationPreferences;

  static getUserNotifications = notificationCrud.getUserNotifications;
  static markAsRead = notificationCrud.markAsRead;
  static markAllAsRead = notificationCrud.markAllAsRead;
  static getUnreadCount = notificationCrud.getUnreadCount;

  static setNavigationRef(navRef: NavigationRef): void {
    if (this.navigationRef && navRef?.userId !== this.navigationRef.userId)
      clearPresentations();
    this.navigationRef = navRef;
    void this.processNotificationQueue();
  }

  static async processNotificationQueue(): Promise<void> {
    const navRef = this.navigationRef;
    await processQueuedNotifications(
      navRef
        ? async (response) => {
            await deepLinkHandleResponse(
              response,
              navRef,
              queueNotification,
              (id) => this.markAsRead(id)
            );
          }
        : undefined
    );
  }

  static setupNotificationListeners(): void {
    if (this.isInitialized) return;
    const navRef = this.navigationRef;
    this.receivedListener = Notifications.addNotificationReceivedListener(
      async (notification) => {
        if (navRef?.isCurrent?.() === false) return;
        logger.info('Notification received in foreground', {
          type: notification.request.content.data?.type,
        });
        // Foreground delivery refreshes the badge. Only an explicit tap
        // may enter the navigation queue for the next launch.
        await this.refreshBadgeFromServer();
      }
    );

    this.responseListener =
      Notifications.addNotificationResponseReceivedListener(
        async (response) => {
          // The shared handler validates the request identifier before
          // routing or marking the notification as read.
          await deepLinkHandleResponse(
            response,
            navRef,
            queueNotification,
            (id) => this.markAsRead(id)
          );
          await this.refreshBadgeFromServer();
        }
      );

    deepLinkProcessLast(navRef, queueNotification, (id) =>
      this.markAsRead(id)
    ).catch((error) => {
      logger.error('Failed to process last notification', error);
    });

    this.isInitialized = true;
    logger.info('Notification listeners initialized successfully');
  }

  static registerListeners(navRef: NavigationRef): void {
    this.setNavigationRef(navRef);
    this.setupNotificationListeners();
    this.addBreadcrumb('Notification listeners registered', 'info');
  }

  static cleanup(): void {
    clearPresentations();
    if (this.receivedListener) {
      this.receivedListener.remove();
      this.receivedListener = null;
    }
    if (this.responseListener) {
      this.responseListener.remove();
      this.responseListener = null;
    }
    this.navigationRef = null;
    this.isInitialized = false;
    logger.info('Notification listeners cleaned up');
    this.addBreadcrumb('Notification listeners cleaned up', 'info');
  }

  static queueNotification = queueNotification;

  /**
   * Recompute the launcher badge count from the user's unread
   * notification rows.
   *
   * 2026-04-30 audit P0-10: callable from app-launch / foreground /
   * resume / mark-read flows so the OS launcher count matches the
   * in-app inbox even when the user reads notifications on web.
   */
  static async refreshBadgeFromServer(): Promise<void> {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        await Notifications.setBadgeCountAsync(0);
        return;
      }
      const unreadCount = await this.getUnreadCount(user.id);
      await Notifications.setBadgeCountAsync(unreadCount);
      logger.info('Badge count refreshed from server', {
        count: unreadCount,
      });
    } catch (error) {
      logger.error('Failed to refresh badge count', error);
    }
  }

  static async setBadgeCount(count: number): Promise<void> {
    await Notifications.setBadgeCountAsync(count);
    this.addBreadcrumb('Badge count updated', 'debug', { count });
  }

  static async clearBadge(): Promise<void> {
    await Notifications.setBadgeCountAsync(0);
    this.addBreadcrumb('Badge cleared', 'debug');
  }

  static async clearAllNotifications(): Promise<void> {
    await clearNotificationQueue();
  }
}
