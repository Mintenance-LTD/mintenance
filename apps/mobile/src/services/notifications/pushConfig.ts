// Expo replaces dot-notation EXPO_PUBLIC references when bundling.
// Older builds without a flag retain their existing registration behaviour.
export const isRemotePushDisabled = () =>
  process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS === 'false';

export const isStagingPushEnabled = () =>
  process.env.EXPO_PUBLIC_ENVIRONMENT === 'staging' &&
  process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS === 'true' &&
  process.env.EXPO_PUBLIC_STAGING_PUSH_FALLBACK === 'true';

// Keep registration scoped to the signed-in session. An OS permission
// alone doesn't imply a token was saved to the correct staging account.
let registeredUser: string | undefined;

export function setStagingPushRegistration(userId: string, ready: boolean) {
  if (!isStagingPushEnabled()) return;
  if (ready) registeredUser = userId;
  else if (registeredUser === userId) registeredUser = undefined;
}

export function clearStagingPushRegistration() {
  registeredUser = undefined;
}

export const supportsForegroundFallback = () =>
  isRemotePushDisabled() || isStagingPushEnabled();

export const needsForegroundFallback = (userId: string) =>
  isRemotePushDisabled() ||
  (isStagingPushEnabled() && registeredUser !== userId);
