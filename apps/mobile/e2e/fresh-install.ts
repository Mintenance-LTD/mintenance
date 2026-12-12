import { execFileSync } from 'node:child_process';

// Expo SecureStore sessions can survive an iOS app reinstall. Limit the
// keychain reset to this workflow's disposable, GitHub-hosted simulator.
export function isHostedQASimulator(
  id: string,
  env: NodeJS.ProcessEnv
): boolean {
  return (
    env.GITHUB_ACTIONS === 'true' &&
    env.RUNNER_ENVIRONMENT === 'github-hosted' &&
    env.RUNNER_OS === 'macOS' &&
    env.MINTENANCE_AGENCY_DEVICE_QA === '1' &&
    env.EXPO_PUBLIC_ENVIRONMENT === 'staging' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) &&
    id === env.DETOX_IOS_UDID
  );
}

export async function freshInstall(permissions?: {
  camera: 'YES' | 'NO';
  photos: 'YES' | 'NO';
}) {
  if (
    device.getPlatform() === 'ios' &&
    isHostedQASimulator(device.id, process.env)
  ) {
    await device.terminateApp();
    execFileSync('applesimutils', ['--byId', device.id, '--clearKeychain'], {
      timeout: 20000,
      stdio: 'pipe',
    });
  }
  await device.launchApp({
    newInstance: true,
    delete: true,
    ...(permissions ? { permissions } : {}),
  });
}
