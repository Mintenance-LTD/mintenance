import { AppState } from 'react-native';
import { supabase } from '../../config/supabase';
import { toastManager } from '../../components/ui/Toast/ToastManager';
import { mobileApiClient } from '../../utils/mobileApiClient';
import { safeNavigate } from '../../navigation/navigationRef';
import { routeForNotification } from './notificationRoutingTable';
import {
  needsForegroundFallback,
  supportsForegroundFallback,
} from './pushConfig';

type AlertRow = {
  id: string;
  user_id: string;
  title: string;
  type: string;
  created_at: string;
  metadata: Record<string, unknown> | null;
};

function alertTitle(row: AlertRow) {
  if (row.type === 'payment' && row.title === 'Refund confirmed')
    return 'Refund confirmed';
  if (row.type === 'contractor_en_route') return 'Contractor on the way';
  if (row.type === 'contractor_arrived') return 'Contractor arrival confirmed';
  if (row.type !== 'contractor_eta') return;
  const { etaMinutes, expiresAt } = row.metadata ?? {};
  if (
    typeof expiresAt !== 'number' ||
    expiresAt <= Date.now() ||
    typeof etaMinutes !== 'number' ||
    !Number.isInteger(etaMinutes) ||
    etaMinutes < 1 ||
    etaMinutes > 10
  )
    return;
  return `Estimated arrival in about ${etaMinutes} minute${etaMinutes === 1 ? '' : 's'}`;
}

/**
 * Push-disabled previews and staging devices awaiting native token registration
 * don't have a native delivery channel, and staging
 * doesn't publish notifications over Realtime. Poll only while active, with
 * user RLS, no older inbox backlog, and no system notification permissions.
 */
export function watchForegroundAlerts(userId: string) {
  if (!supportsForegroundFallback()) return () => undefined;
  const displayed = new Set<string>();
  const seen = new Map<string, number>();
  const start = Date.now();
  let interval: ReturnType<typeof setInterval> | undefined;
  let current: AbortController | undefined;

  const poll = async (signal: AbortSignal) => {
    if (
      signal.aborted ||
      AppState.currentState !== 'active' ||
      !needsForegroundFallback(userId)
    )
      return;
    const since = Math.max(start, Date.now() - 60_000);
    for (const [id, timestamp] of seen) if (timestamp < since) seen.delete(id);
    const { data, error } = await supabase
      .from('notifications')
      .select('id,user_id,title,type,created_at,metadata')
      .eq('user_id', userId)
      .eq('read', false)
      .in('type', [
        'contractor_en_route',
        'contractor_eta',
        'contractor_arrived',
        'payment',
      ])
      .gte('created_at', new Date(since).toISOString())
      .order('created_at', { ascending: false })
      .limit(10)
      .abortSignal(signal);
    if (error || signal.aborted || !data?.length) return;
    const rows = (data as AlertRow[]).filter((row) => {
      const timestamp = Date.parse(row.created_at);
      return (
        row.user_id === userId &&
        !seen.has(row.id) &&
        timestamp >= since &&
        timestamp <= Date.now() + 5000 &&
        !!alertTitle(row)
      );
    });
    if (!rows.length) return;
    const prefs = await mobileApiClient.get<{
      user_id: string;
      in_app_enabled: boolean;
      disabled_types: string[];
    }>('/api/user/notification-preferences', {
      signal,
      timeout: 5000,
      retries: 0,
    });
    if (
      signal.aborted ||
      AppState.currentState !== 'active' ||
      !needsForegroundFallback(userId) ||
      prefs.user_id !== userId
    )
      return;
    for (const row of rows) seen.set(row.id, Date.parse(row.created_at));
    if (!prefs.in_app_enabled) return;
    const trips = new Set<unknown>();
    for (const row of rows) {
      const title = alertTitle(row);
      if (!title || prefs.disabled_types.includes(row.type)) continue;
      const trip = row.metadata?.tripId;
      if (trip && trips.has(trip)) continue;
      if (trip) trips.add(trip);
      const id = 'inbox-' + row.id;
      displayed.add(id);
      toastManager.info(title, 'Tap for details', {
        id,
        duration: 6000,
        hapticFeedback: false,
        onDismiss: () => displayed.delete(id),
        onPress: () => {
          if (signal.aborted) return;
          toastManager.dismiss(id);
          displayed.delete(id);
          const route = routeForNotification(row.type, row.metadata);
          safeNavigate(route.screen, route.params);
        },
      });
    }
  };

  function stop() {
    current?.abort();
    current = undefined;
    clearInterval(interval);
    for (const id of displayed) toastManager.dismiss(id);
    displayed.clear();
  }
  function onState(state: string) {
    if (state !== 'active') return stop();
    if (current) return;
    current = new AbortController();
    const { signal } = current;
    let busy = false;
    const run = () => {
      if (busy) return;
      busy = true;
      void poll(signal)
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    };
    interval = setInterval(run, 15_000);
    run();
  }
  const subscription = AppState.addEventListener('change', onState);
  onState(AppState.currentState);
  return () => {
    subscription.remove();
    stop();
  };
}
