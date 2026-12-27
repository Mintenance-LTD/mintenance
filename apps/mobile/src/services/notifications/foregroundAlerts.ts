import { AppState } from 'react-native';
import { supabase } from '../../config/supabase';
import { toastManager } from '../../components/ui/Toast/ToastManager';
import { mobileApiClient } from '../../utils/mobileApiClient';
import { safeNavigate } from '../../navigation/navigationRef';
import { routeForNotification } from './notificationRoutingTable';
import {
  alreadyPresented,
  clearPresentations,
  recordPresentation,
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
 * The staging inbox is not published over Realtime. Check it while active
 * even after token registration, since the provider may not deliver.
 */
export function watchForegroundAlerts(userId: string) {
  if (!supportsForegroundFallback()) return () => undefined;
  const displayed = new Set<string>();
  const superseded = new Map<string, number>();
  const start = Date.now();
  let interval: ReturnType<typeof setInterval> | undefined;
  let current: AbortController | undefined;

  const poll = async (signal: AbortSignal) => {
    if (signal.aborted || AppState.currentState !== 'active') return;
    const since = Math.max(start, Date.now() - 60_000);
    for (const [id, created] of superseded) {
      if (created < since) superseded.delete(id);
    }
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
        !!row.id &&
        !superseded.has(row.id) &&
        !alreadyPresented(userId, row.id) &&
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
      prefs.user_id !== userId
    )
      return;
    if (!prefs.in_app_enabled) return;
    // Rows are newest first. An older milestone should not surface on the
    // next poll, even if the latest was read. This is local to the inbox,
    // independent of native delivery deduplication by exact notification ID.
    const trips = new Set<string>();
    for (const row of rows) {
      const title = alertTitle(row);
      if (!title || prefs.disabled_types.includes(row.type)) continue;
      const trip = row.metadata?.tripId;
      if (row.type !== 'payment' && typeof trip === 'string' && trip) {
        if (trips.has(trip)) {
          if (superseded.size < 128)
            superseded.set(row.id, Date.parse(row.created_at));
          continue;
        }
        trips.add(trip);
      }
      // The native handler may have run while preferences were loading.
      if (alreadyPresented(userId, row.id)) continue;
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
      recordPresentation(userId, row.id);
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
    clearPresentations();
  };
}
