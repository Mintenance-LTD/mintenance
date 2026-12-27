import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { useAuth } from '../contexts/AuthContext';
import { NotificationService } from '../services/NotificationService';
import {
  isRemotePushDisabled,
  setStagingPushRegistration,
} from '../services/notifications/pushConfig';
import { logger } from '../utils/logger';
import { addBreadcrumb, captureException } from '../config/sentry';

const RETRY_DELAYS = [5_000, 30_000];
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;
type Trigger = 'mount' | 'foreground' | 'rotation' | 'retry';

/**
 * Recover failed registrations without asking for permission. A native token
 * can roll over while the app is running, even after a successful sign-in.
 * Keep locks, retries and token events local to the signed-in account.
 */
export function useEnsurePushTokenRegistered(): void {
  const { user } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    if (isRemotePushDisabled()) return;
    if (!userId || (!Device.isDevice && Platform.OS !== 'android')) return;

    let cancelled = false;
    let inFlight = false;
    let lastSuccess: number | undefined;
    let pendingRotation: Notifications.DevicePushToken | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let retryCount = 0;

    const tryRegister = async (trigger: Trigger) => {
      if (cancelled || inFlight) return;
      if (retry) clearTimeout(retry);
      inFlight = true;
      const devicePushToken = pendingRotation;
      pendingRotation = undefined;
      let source = 'getPermissionsAsync';
      try {
        const { status } = await Notifications.getPermissionsAsync();
        if (cancelled) return;
        if (status !== 'granted') {
          setStagingPushRegistration(userId, false);
          lastSuccess = undefined;
          retryCount = 0;
          return;
        }
        if (
          !devicePushToken &&
          lastSuccess !== undefined &&
          Date.now() - lastSuccess < REFRESH_AFTER_MS
        )
          return;

        source = 'getExpoPushTokenAsync';
        const token = await NotificationService.initialize({
          promptIfUndetermined: false,
          ...(devicePushToken && { devicePushToken }),
        });
        if (cancelled) return;
        if (!token) throw new Error('No Expo token despite granted permission');

        source = 'savePushToken';
        await NotificationService.savePushToken(userId, token);
        if (cancelled) return;
        lastSuccess = Date.now();
        retryCount = 0;
        addBreadcrumb('Push token registration confirmed', 'auth', { trigger });
      } catch (error) {
        if (cancelled) return;
        setStagingPushRegistration(userId, false);
        lastSuccess = undefined;
        logger.warn('[push-retry] registration failed', { source, trigger });
        // Report the first failure per retry sequence, never the device token.
        if (!retryCount) {
          captureException(
            error instanceof Error
              ? error
              : new Error('Push registration failed'),
            {
              trigger,
              source: `useEnsurePushTokenRegistered.${source}`,
            }
          );
        }
        const delay = RETRY_DELAYS[retryCount];
        if (delay !== undefined) {
          retryCount++;
          retry = setTimeout(() => {
            if (AppState.currentState === 'active') void tryRegister('retry');
          }, delay);
        }
      } finally {
        inFlight = false;
        // The old request may have taken several seconds. Don't miss a
        // replacement native token that arrived during the network call.
        if (!cancelled && pendingRotation) void tryRegister('rotation');
      }
    };

    const tokenSubscription = Notifications.addPushTokenListener((token) => {
      pendingRotation = token;
      void tryRegister('rotation');
    });
    const mountTimer = setTimeout(() => void tryRegister('mount'), 1500);
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') {
        retryCount = 0;
        void tryRegister('foreground');
      }
    });

    return () => {
      cancelled = true;
      clearTimeout(mountTimer);
      if (retry) clearTimeout(retry);
      subscription.remove();
      tokenSubscription.remove();
    };
  }, [userId]);
}
