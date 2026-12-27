// Expo replaces dot-notation EXPO_PUBLIC references when bundling.
// Older builds without a flag retain their existing registration behaviour.
export const isRemotePushDisabled = () =>
  process.env.EXPO_PUBLIC_ENABLE_PUSH_NOTIFICATIONS === 'false';
