/**
 * NotificationPushDispatcher — owns the Expo Push call + failed-push
 * retry enqueue. Extracted from NotificationService in R2 so the
 * facade can stay under the 500-line limit and so preferences + push
 * delivery stay in separate modules.
 *
 * Failure model (same behaviour as Sprint 7 / 5.6):
 *  - no_push_tokens: terminal, user never registered a device
 *  - expo_http_* / network: enqueue to notification_queue with
 *    status='failed_push' for the /api/cron/notification-processor
 *    retry loop
 */

import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { NotificationAgent } from '../agents/NotificationAgent';
import { recordPushReceipt } from './PushReceiptService';
import { beginPushAttempt, finishPushAttempt } from './PushAttemptService';
import { androidChannel, expoPushHeaders, isExpoPushToken } from './expoPush';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export interface PushDispatchParams {
  userId: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  notificationType?: string;
  actionUrl?: string;
  metadata?: Record<string, unknown>;
  /**
   * Optional id of the `notifications` row that will be flagged
   * push_sent after Expo accepts all outstanding devices. Omitted
   * for out-of-band push (e.g. bulk broadcasts that skip the
   * in-app row entirely).
   */
  notificationId?: string;
  /** Server-owned retry state; never forwarded to the device. */
  acceptedDeviceIds?: string[];
}

// Match the native routing table. Never put names, previews, arbitrary
// metadata or URLs in a push payload even when retrying an older queue row.
function privatePushData(params: PushDispatchParams) {
  const safe: Record<string, string> = { recipientUserId: params.userId };
  const type = params.notificationType ?? params.data?.type;
  if (typeof type === 'string' && /^[a-z_]{1,64}$/.test(type)) safe.type = type;
  for (const [key, value] of Object.entries(params.data ?? {})) {
    if (
      /^(?:appointment|conversation|escrow|job|meeting|notification|property|quote|sender|thread|phoneCall|phone_call|workWindowProposal)(?:Id|_id)$/.test(
        key
      ) &&
      typeof value === 'string' &&
      /^[a-zA-Z0-9_-]{1,80}$/.test(value)
    )
      safe[key] = value;
  }
  return safe;
}

export interface PushDispatchResult {
  sent: boolean;
  reason?: string;
  acceptedDeviceIds?: string[];
}

// Keep lock-screen copy independent of the sender, job, address, amount
// and free-form message. Only bounded arrival estimates are public.
function pushPresentation(params: PushDispatchParams) {
  const type = params.notificationType ?? params.data?.type;
  const channel = androidChannel(type);
  const urgent = ['job-updates', 'payments', 'messages'].includes(channel);
  let body = 'Open the app to see your update.';
  let ttl: number | undefined;
  if (type === 'contractor_eta') {
    ttl = 60;
    const minutes = params.data?.etaMinutes;
    if (
      typeof minutes === 'number' &&
      Number.isInteger(minutes) &&
      minutes > 0 &&
      minutes <= 10
    ) {
      body = `Estimated arrival in about ${minutes} minute${minutes === 1 ? '' : 's'}.`;
    }
  } else if (type === 'contractor_en_route' || type === 'contractor_arrived') {
    ttl = 180;
    body =
      type === 'contractor_arrived'
        ? 'Contractor arrival confirmed.'
        : 'Contractor on the way.';
  } else if (type === 'payment' && params.title === 'Refund confirmed') {
    body = 'Refund confirmed. Open the app for details.';
  }
  return { body, ...(urgent && { priority: 'high' }), ...(ttl && { ttl }) };
}

/**
 * Count unread notifications for a user. Used to populate the iOS/Android
 * app icon badge in the Expo push payload — without `badge`, the OS
 * delivers the banner but never updates the launcher counter when the app
 * is backgrounded or killed (2026-04-30 audit P0-10).
 *
 * Failure here is non-fatal: we'll send the push without a badge rather
 * than block delivery on a count query.
 */
async function getUnreadCountForUser(userId: string): Promise<number | null> {
  try {
    const { count, error } = await serverSupabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('read', false);

    if (error) {
      logger.warn('Failed to fetch unread count for badge (non-fatal)', {
        service: 'NotificationPushDispatcher',
        userId,
        error: error.message,
      });
      return null;
    }
    return typeof count === 'number' ? count : null;
  } catch (err) {
    logger.warn('getUnreadCountForUser threw (non-fatal)', {
      service: 'NotificationPushDispatcher',
      userId,
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

async function markNotificationPushSent(notificationId: string): Promise<void> {
  // Expo ticket acceptance is not proof of delivery to the device.
  try {
    const { error } = await serverSupabase
      .from('notifications')
      .update({
        push_sent: true,
      })
      .eq('id', notificationId);
    if (error) {
      logger.warn('Failed to mark notification push_sent=true (non-fatal)', {
        service: 'NotificationPushDispatcher',
        notificationId,
        error: error.message,
      });
    }
  } catch (err) {
    // Best-effort observability — never fail the push path on this.
    logger.warn('markNotificationPushSent threw', {
      service: 'NotificationPushDispatcher',
      notificationId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function sendPushToDevice(
  params: PushDispatchParams
): Promise<PushDispatchResult> {
  let failureReason: string | null = null;
  const acceptedDeviceIds = new Set(params.acceptedDeviceIds ?? []);
  const deadline = Date.now() + 20_000;

  try {
    const { data: registeredTokens, error: tokenError } = await serverSupabase
      .from('user_push_tokens')
      .select('id, push_token, is_active, platform')
      .eq('user_id', params.userId);

    if (tokenError) throw new Error('push_token_lookup_failed');
    const tokens = (registeredTokens ?? []).filter(
      (token) =>
        token.is_active !== false &&
        isExpoPushToken(token.push_token) &&
        !acceptedDeviceIds.has(token.id)
    );

    if (tokens.length === 0) {
      if (acceptedDeviceIds.size && params.notificationId) {
        await markNotificationPushSent(params.notificationId);
      }
      return acceptedDeviceIds.size
        ? { sent: true, acceptedDeviceIds: [...acceptedDeviceIds] }
        : { sent: false, reason: 'no_push_tokens' };
    }

    // 2026-04-30 audit P0-10: include the user's current unread count so
    // the OS launcher badge updates even when the app is killed.
    const unreadCount = await getUnreadCountForUser(params.userId);

    for (let offset = 0; offset < tokens.length; offset += 100) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        failureReason = 'push_time_budget_exhausted';
        break;
      }
      const batch = tokens.slice(offset, offset + 100);
      const messages = batch.map((t) => ({
        to: t.push_token,
        // Tokens can remain valid after an offline logout. The OS renders
        // banners before the app can check the current authenticated user.
        title: 'Mintenance',
        ...pushPresentation(params),
        sound: 'default',
        // A queued notification may be tapped after an account switch.
        // Only the server's delivery target can identify its recipient.
        data: privatePushData(params),
        ...(t.platform === 'android' && {
          channelId: androidChannel(
            params.notificationType ?? params.data?.type
          ),
        }),
        ...(typeof unreadCount === 'number' ? { badge: unreadCount } : {}),
      }));

      const attemptId = await beginPushAttempt(
        params.userId,
        params.notificationId,
        batch.length
      );
      let needsReview = false;
      const response = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: expoPushHeaders(),
        body: JSON.stringify(messages),
        signal: AbortSignal.timeout(Math.min(10_000, remainingMs)),
      });

      if (!response.ok) {
        needsReview = true;
        failureReason = `expo_http_${response.status}`;
        logger.warn('Expo push API returned non-OK status', {
          service: 'NotificationPushDispatcher',
          status: response.status,
          userId: params.userId,
        });
      } else {
        const result = await response.json();
        // HTTP 200 can contain rejected tickets. Validate one ticket per device.
        const tickets = Array.isArray(result?.data) ? result.data : [];
        if (tickets.length !== batch.length) {
          needsReview = true;
          failureReason = 'expo_invalid_ticket_response';
        } else {
          for (let index = 0; index < batch.length; index++) {
            const ticket = tickets[index];
            if (
              ticket?.status === 'ok' &&
              typeof ticket.id === 'string' &&
              ticket.id
            ) {
              acceptedDeviceIds.add(batch[index].id);
              try {
                await recordPushReceipt(
                  ticket.id,
                  params.userId,
                  batch[index].id,
                  batch[index].push_token
                );
              } catch {
                needsReview = true;
                // Do not resend an accepted push just because its journal failed.
                // Surface the observability failure separately for operations.
                logger.error(
                  'Accepted push receipt could not be recorded',
                  undefined,
                  {
                    service: 'NotificationPushDispatcher',
                    notificationId: params.notificationId,
                  }
                );
              }
            } else {
              if (ticket?.status !== 'error') needsReview = true;
              // Never log provider messages: they can contain the device token.
              failureReason = 'expo_ticket_rejected';
              if (ticket?.details?.error === 'DeviceNotRegistered') {
                const { error } = await serverSupabase
                  .from('user_push_tokens')
                  .delete()
                  .eq('user_id', params.userId)
                  .eq('id', batch[index].id)
                  .eq('push_token', batch[index].push_token);
                if (error) failureReason = 'push_token_removal_failed';
              }
            }
          }
        }
      }
      try {
        await finishPushAttempt(attemptId, needsReview);
      } catch {
        // The pre-send row remains started and will be surfaced by recovery.
        logger.error('Push attempt checkpoint requires recovery', undefined, {
          service: 'NotificationPushDispatcher',
          attemptId,
        });
      }
    }
    if (!failureReason) {
      if (params.notificationId)
        await markNotificationPushSent(params.notificationId);
      return { sent: true, acceptedDeviceIds: [...acceptedDeviceIds] };
    }
  } catch {
    failureReason = 'push_dispatch_failed';
    logger.warn('Failed to send push notification', {
      service: 'NotificationPushDispatcher',
      userId: params.userId,
      error: failureReason,
    });
  }

  // Only retry when we had tokens but the send failed.
  // "no_push_tokens" is a terminal state (user never registered).
  if (failureReason && params.notificationType) {
    try {
      // 2026-05-01 audit follow-up (review pass 4): thread the original
      // notifications-row id through metadata so the retry path can flip
      // push_sent on the existing row instead of creating a duplicate.
      // Falls back to whatever metadata the caller already supplied.
      const queueMetadata: Record<string, unknown> = {
        ...(params.metadata ?? {}),
        push_accepted_device_ids: [...acceptedDeviceIds],
      };
      if (params.notificationId) {
        queueMetadata.original_notification_id = params.notificationId;
      }

      const { error: queueError } = await serverSupabase
        .from('notification_queue')
        .insert({
          user_id: params.userId,
          notification_type: params.notificationType,
          priority: NotificationAgent.getNotificationPriority(
            params.notificationType
          ),
          title: params.title,
          message: params.body,
          action_url: params.actionUrl ?? null,
          metadata: queueMetadata,
          scheduled_for: new Date().toISOString(),
          status: 'failed_push',
          retry_count: 0,
          last_retry_at: null,
          error_message: failureReason,
        });
      if (queueError) throw new Error('push_retry_enqueue_failed');
      logger.info('Failed push enqueued for retry', {
        service: 'NotificationPushDispatcher',
        userId: params.userId,
        failureReason,
        notificationId: params.notificationId,
      });
    } catch (enqueueError) {
      logger.error(
        'Failed to enqueue failed-push for retry — notification permanently lost',
        enqueueError,
        {
          service: 'NotificationPushDispatcher',
          userId: params.userId,
          originalFailure: failureReason,
        }
      );
    }
  }

  return {
    sent: false,
    reason: failureReason ?? 'unknown',
    acceptedDeviceIds: [...acceptedDeviceIds],
  };
}
