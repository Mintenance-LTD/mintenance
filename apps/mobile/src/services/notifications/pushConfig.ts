// Expo replaces dot-notation EXPO_PUBLIC references when bundling.
// Older builds without a flag retain their existing registration behaviour.
export const isRemotePushDisabled = () =>
  process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS === 'false';

export const isStagingPushEnabled = () =>
  process.env.EXPO_PUBLIC_ENVIRONMENT === 'staging' &&
  process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS === 'true' &&
  process.env.EXPO_PUBLIC_STAGING_PUSH_FALLBACK === 'true';

export const supportsForegroundFallback = () =>
  isRemotePushDisabled() || isStagingPushEnabled();

// Registration does not mean Expo can deliver. Share only confirmed
// foreground presentations between the native handler and inbox poller.
const presented = new Map<string, number>();
const MAX_PRESENTATIONS = 128;
const PRESENTATION_TTL = 120_000;

function presentationKey(userId: unknown, notificationId: unknown) {
  if (
    !supportsForegroundFallback() ||
    typeof userId !== 'string' ||
    !userId ||
    userId.length > 128 ||
    typeof notificationId !== 'string' ||
    !notificationId ||
    notificationId.length > 128
  )
    return;
  return JSON.stringify([userId, notificationId]);
}

export function alreadyPresented(userId: unknown, notificationId: unknown) {
  const key = presentationKey(userId, notificationId);
  if (!key) return false;
  const until = presented.get(key);
  if (until && until > Date.now()) return true;
  presented.delete(key);
  return false;
}

export function recordPresentation(userId: unknown, notificationId: unknown) {
  const key = presentationKey(userId, notificationId);
  if (!key) return;
  const now = Date.now();
  for (const [prior, until] of presented) {
    if (until <= now || presented.size >= MAX_PRESENTATIONS)
      presented.delete(prior);
    else break;
  }
  presented.set(key, now + PRESENTATION_TTL);
}

export function clearPresentations() {
  presented.clear();
}
