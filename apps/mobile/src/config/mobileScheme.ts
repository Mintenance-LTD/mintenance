import Constants from 'expo-constants';

// Keep native browser and payment returns inside the binary that started
// the flow, including a beta APK installed alongside the store app.
export function resolveMobileScheme(scheme: unknown) {
  if (scheme === 'mintenance-staging-beta' || scheme === 'mintenance-staging')
    return scheme;
  return 'mintenance';
}

export const mobileScheme = resolveMobileScheme(Constants?.expoConfig?.scheme);
