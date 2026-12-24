/**
 * NotificationService — single entry point for creating user-visible
 * notifications. ALL outbound notifications (in-app, push) flow through
 * `createNotification()`. Direct `.from('notifications').insert(...)`
 * is forbidden in new code — it silently drops push + bypasses user
 * preferences. See commit 8fed54ed for the two call sites that fix
 * uncovered this rule.
 *
 * R2 of docs/RETENTION_ROADMAP_2026.md: now consults
 * `user_notification_preferences` for per-channel + per-type + quiet
 * hours before firing anything. Defaults are permissive — a user with
 * no preferences row gets every channel on and zero quiet hours
 * (backwards compatible with every pre-R2 account).
 *
 * Architecture:
 *   createNotification()
 *       ↓ loadPreferences()
 *       ↓ isTypeDisabled() — short-circuit if muted
 *       ↓ NotificationAgent.shouldSendImmediately() — timing
 *       ↓ isInQuietHours() — defer if quiet
 *       ↓ in-app insert (if prefs.in_app_enabled)
 *       ↓ await sendPushToDevice() (if prefs.push_enabled)
 */

import { serverSupabase } from '@/lib/api/supabaseServer';
import { logger } from '@mintenance/shared';
import { NotificationAgent } from '../agents/NotificationAgent';
import {
  loadPreferences,
  NotificationPreferencesUnavailableError,
  isTypeDisabled,
  isAlwaysOnType,
  nextQuietHoursEndUTC,
  type UserNotificationPreferences,
} from './NotificationPreferenceResolver';
import { sendPushToDevice } from './NotificationPushDispatcher';
import { directContactAllowed } from '../support/contact-safety';

interface CreateNotificationParams {
  /** Surface persistence failures to callers that track durable delivery. */
  throwOnError?: boolean;
  userId: string;
  type: string;
  title: string;
  message: string;
  actionUrl?: string;
  metadata?: Record<string, unknown>;
  /**
   * Suppress the push channel for this notification even when the user
   * has push enabled. Use for retention digests where the user has
   * already received the email — without this flag they'd get a double
   * notification (email + push) for the same event.
   *
   * The in-app row + per-type mute + quiet-hours rules still apply.
   * 2026-04-30 audit P0-10 follow-up.
   */
  inAppOnly?: boolean;
  /**
   * Caller-supplied SOFT deferral (2026-07-17): deliver no earlier
   * than this instant, routed through the existing notification_queue
   * mechanism (same drain path as quiet-hours/engagement deferrals).
   * Used by JobNotificationService to respect a contractor's
   * service-area preferred working hours. Ignored for ALWAYS_ON types,
   * for past instants, and it never suppresses — only delays. The
   * recipient's own mute/quiet-hours/channel prefs still apply.
   */
  deferUntil?: Date;
}

async function insertInAppNotification(
  params: CreateNotificationParams
): Promise<string | null> {
  const { data, error } = await serverSupabase
    .from('notifications')
    .insert({
      user_id: params.userId,
      type: params.type,
      title: params.title,
      message: params.message,
      action_url: params.actionUrl ?? null,
      ...(params.metadata && Object.keys(params.metadata).length > 0
        ? { metadata: params.metadata }
        : {}),
      read: false,
      created_at: new Date().toISOString(),
    })
    .select('id')
    .single();

  if (error) {
    logger.error('Error inserting in-app notification', {
      service: 'NotificationService',
      error: error.message,
      userId: params.userId,
    });
    if (params.throwOnError) throw new Error('notification_insert_failed');
    return null;
  }
  return data.id;
}

export class NotificationService {
  /** Durable, idempotent scheduled delivery. Preferences are checked by the queue processor. */
  static async enqueueScheduled(
    params: CreateNotificationParams & { id: string; scheduledFor: Date }
  ): Promise<void> {
    const { error } = await serverSupabase.from('notification_queue').upsert(
      {
        id: params.id,
        user_id: params.userId,
        notification_type: params.type,
        title: params.title,
        message: params.message,
        action_url: params.actionUrl,
        metadata: params.metadata ?? {},
        scheduled_for: params.scheduledFor.toISOString(),
        priority: 'high',
        status: 'pending',
        retry_count: 0,
      },
      { onConflict: 'id', ignoreDuplicates: true }
    );
    if (error) throw new Error('Could not save scheduled notification');
  }

  /**
   * Create a notification (intelligent routing + preference-aware).
   * Public API — use this instead of any direct DB insert.
   *
   * Returns the notification id (if inserted now) or the queue id (if
   * deferred). Returns null when the user has muted this notification
   * type or if the insert failed. With throwOnError, persistence failures
   * reject instead of being indistinguishable from preference suppression.
   */
  static async createNotification(
    params: CreateNotificationParams
  ): Promise<string | null> {
    try {
      const prefs = await loadPreferences(params.userId);

      // Per-type hard mute — no channel fires, no queue entry.
      if (isTypeDisabled(prefs, params.type)) {
        logger.info('Notification suppressed by user preference', {
          service: 'NotificationService',
          userId: params.userId,
          type: params.type,
        });
        return null;
      }

      // Payment confirmations and "on the way" alerts are time-critical.
      // Respect the chosen channels but skip all timing-based deferrals.
      if (isAlwaysOnType(params.type)) {
        return await this.fireImmediately(params, prefs);
      }

      const sendDecision = await NotificationAgent.shouldSendImmediately(
        params.userId,
        params.type,
        { userId: params.userId }
      );

      // Quiet-hours override — force to queue if currently quiet.
      let immediate = sendDecision.immediate;
      let scheduledFor = sendDecision.scheduledFor;
      if (immediate) {
        const end = nextQuietHoursEndUTC(prefs);
        if (end) {
          immediate = false;
          scheduledFor = end;
        }
      }

      // Caller-supplied soft deferral (2026-07-17, contractor
      // preferred-hours): push the scheduled time out to deferUntil if
      // that is LATER than whatever the quiet-hours/engagement logic
      // picked. Never applies to always-on types and never turns a
      // deferral back into an immediate send.
      if (params.deferUntil && params.deferUntil.getTime() > Date.now()) {
        if (immediate || !scheduledFor || params.deferUntil > scheduledFor) {
          immediate = false;
          scheduledFor = params.deferUntil;
        }
      }

      if (immediate) {
        return await this.fireImmediately(params, prefs);
      }

      return await this.scheduleForLater(
        params,
        scheduledFor,
        sendDecision.reason
      );
    } catch (error) {
      if (error instanceof NotificationPreferencesUnavailableError) {
        const retryAt = new Date(
          Math.max(Date.now() + 5 * 60_000, params.deferUntil?.getTime() ?? 0)
        );
        return this.scheduleForLater(
          params,
          retryAt,
          'Preference lookup unavailable'
        );
      }
      logger.error('Error in createNotification', error, {
        service: 'NotificationService',
        userId: params.userId,
      });
      if (params.throwOnError) throw error;
      return null;
    }
  }

  /**
   * Insert in-app + fire push now, both subject to individual channel
   * preferences. If both are disabled the call still returns null — no
   * user-visible delivery happened.
   */
  private static async fireImmediately(
    params: CreateNotificationParams,
    prefs: UserNotificationPreferences
  ): Promise<string | null> {
    if (
      !(await directContactAllowed(params.type, params.metadata, params.userId))
    )
      return null;
    // Strict callers need a durable receipt even when in-app delivery is
    // disabled. Queue push-only delivery rather than returning an ambiguous
    // null after a provider attempt; the processor records its final outcome.
    if (
      params.throwOnError &&
      !prefs.in_app_enabled &&
      prefs.push_enabled &&
      !params.inAppOnly
    ) {
      return this.scheduleForLater(
        params,
        new Date(),
        'Durable push-only delivery'
      );
    }
    let notificationId: string | null = null;

    if (prefs.in_app_enabled) {
      notificationId = await insertInAppNotification(params);
    }

    if (prefs.push_enabled && !params.inAppOnly) {
      // Await the bounded dispatch so serverless shutdown cannot interrupt
      // delivery or persistence of a retry. Acceptance is not device delivery.
      // `inAppOnly` callers (e.g. retention digests) opt out here
      // because they already delivered through email and would
      // otherwise double-notify the user.
      // 2026-05-26 audit-54 P1: spread metadata into the push data
      // payload. Expo only delivers the `data` field to the mobile
      // app, and the mobile routingTable reads jobId / conversationId
      // / propertyId / appointmentId etc. from that payload — not
      // from the top-level `metadata` arg (which never crosses the
      // FCM/APNS wire). Without this spread, push taps fell through
      // to the inbox even when the server knew exactly which job /
      // thread / property to deep-link to.
      await sendPushToDevice({
        userId: params.userId,
        title: params.title,
        body: params.message,
        data: {
          ...(params.metadata ?? {}),
          notificationId: notificationId ?? undefined,
          type: params.type,
          actionUrl: params.actionUrl,
        },
        notificationType: params.type,
        actionUrl: params.actionUrl,
        metadata: params.metadata,
        notificationId: notificationId ?? undefined,
      });
    }

    return notificationId;
  }

  /**
   * Queue via the NotificationAgent for deferred delivery (engagement
   * timing or quiet hours).
   */
  private static async scheduleForLater(
    params: CreateNotificationParams,
    scheduledFor: Date | undefined,
    reason: string | undefined
  ): Promise<string | null> {
    const priority = NotificationAgent.getNotificationPriority(params.type);
    const at = scheduledFor || new Date();

    // 2026-05-25 audit-42 P2: previously the inAppOnly flag was honoured
    // only on the immediate path (see fireImmediately above). When the
    // notification got deferred — engagement-timing or quiet-hours —
    // the queue drain in NotificationProcessorService.sendPendingNotification
    // had no idea the caller had asked to suppress push, so retention
    // digests etc. silently double-notified after the deferral. Stash
    // an internal `_in_app_only` flag in the queue's metadata JSONB so
    // the processor can honour the same gate. notification_queue.metadata
    // is JSONB live (verified 2026-05-25 via information_schema), so no
    // migration needed. Underscore prefix marks it as internal — not
    // intended to surface in deep-link payloads.
    const queueMetadata = params.inAppOnly
      ? { ...(params.metadata ?? {}), _in_app_only: true }
      : params.metadata;

    const queueId = await NotificationAgent.queueNotification({
      userId: params.userId,
      notificationType: params.type,
      title: params.title,
      message: params.message,
      actionUrl: params.actionUrl,
      metadata: queueMetadata,
      scheduledFor: at,
      priority,
    });

    if (!queueId && params.throwOnError) {
      throw new Error('notification_enqueue_failed');
    }

    logger.info('Notification queued', {
      service: 'NotificationService',
      userId: params.userId,
      type: params.type,
      scheduledFor: at.toISOString(),
      reason,
    });

    return queueId;
  }

  /**
   * Flip `email_sent = true` on a notifications row once an email
   * provider accepted the message. Mirrors the push-side path that
   * NotificationPushDispatcher.markNotificationPushSent handles
   * internally. Also populates `delivered_at` only when it's still
   * null — whichever channel lands first wins that timestamp.
   *
   * Safe to call with a null/undefined id (no-op); saves every
   * call-site from guarding around the "notification insert failed
   * so we have no id" case.
   *
   * Intentionally best-effort: an UPDATE failure logs a warning but
   * never throws. Observability must not break user-visible email
   * delivery paths.
   */
  static async markEmailSent(
    notificationId: string | null | undefined
  ): Promise<void> {
    if (!notificationId) return;
    try {
      const { error } = await serverSupabase
        .from('notifications')
        .update({
          email_sent: true,
          delivered_at: new Date().toISOString(),
        })
        .eq('id', notificationId)
        .is('delivered_at', null);
      if (error) {
        // Try again without the delivered_at guard so email_sent
        // still flips even if push got there first.
        const { error: flagOnlyError } = await serverSupabase
          .from('notifications')
          .update({ email_sent: true })
          .eq('id', notificationId);
        if (flagOnlyError) {
          logger.warn(
            'Failed to mark notification email_sent=true (non-fatal)',
            {
              service: 'NotificationService',
              notificationId,
              error: flagOnlyError.message,
            }
          );
        }
      }
    } catch (err) {
      logger.warn('markEmailSent threw', {
        service: 'NotificationService',
        notificationId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  /**
   * Track notification engagement (opened, clicked, dismissed).
   * Kept here (and not in a dispatcher) because engagement data feeds
   * back into NotificationAgent's timing model.
   */
  static async trackEngagement(
    notificationId: string,
    userId: string,
    engagement: {
      opened?: boolean;
      clicked?: boolean;
      dismissed?: boolean;
    }
  ): Promise<void> {
    try {
      const { data: notification } = await serverSupabase
        .from('notifications')
        .select('type')
        .eq('id', notificationId)
        .eq('user_id', userId)
        .single();

      if (!notification) return;

      await NotificationAgent.trackEngagement(
        notificationId,
        userId,
        notification.type,
        engagement
      );
    } catch (error) {
      logger.error('Error tracking notification engagement', error, {
        service: 'NotificationService',
        notificationId,
        userId,
      });
    }
  }
}
