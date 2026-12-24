import { execFileSync } from 'node:child_process';

export function focusedPackage(windows: string): string {
  // Never publish raw window titles, view hierarchies or user input to CI.
  return (
    windows.match(/mCurrentFocus=Window\{[^}\r\n]*?\s([\w.]+)\//)?.[1] ??
    'unknown'
  );
}

export function reportAndroidFocus() {
  if (
    process.env.GITHUB_ACTIONS !== 'true' ||
    process.env.RUNNER_ENVIRONMENT !== 'github-hosted' ||
    process.env.EXPO_PUBLIC_ENVIRONMENT !== 'staging' ||
    device.getPlatform() !== 'android' ||
    !/^emulator-\d+$/.test(device.id)
  )
    return;
  try {
    // Recent images put mCurrentFocus in the display section. Older
    // images include it in the per-window dump.
    for (const section of ['displays', 'windows']) {
      const windows = execFileSync(
        'adb',
        ['-s', device.id, 'shell', 'dumpsys', 'window', section],
        { encoding: 'utf8', timeout: 3000, stdio: 'pipe' }
      );
      const name = focusedPackage(windows);
      if (name !== 'unknown') {
        console.info('Android foreground package:', name);
        return;
      }
    }
    console.info('Android foreground package: unknown');
  } catch {
    console.info('Android foreground package unavailable');
  }
}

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
  const simulator =
    device.getPlatform() === 'ios' &&
    isHostedQASimulator(device.id, process.env);
  if (simulator) {
    await device.terminateApp();
    // Use the already selected and booted simulator directly. A timeout
    // or failed reset must stop this case before any credentials are used.
    execFileSync('xcrun', ['simctl', 'keychain', device.id, 'reset'], {
      timeout: 60000,
      stdio: 'pipe',
    });
  }
  await device.launchApp({
    newInstance: true,
    delete: true,
    // Make unrelated permission prompts deterministic on the disposable
    // simulator. Camera and library permissions remain scenario-specific.
    ...(simulator
      ? {
          permissions: {
            location: 'never' as const,
            notifications: 'NO' as const,
            ...permissions,
          },
        }
      : permissions
        ? { permissions }
        : {}),
  });
}

type OfflineStage = 'install' | 'launch' | 'welcome' | 'login' | 'reachability';
export async function offlineStage(
  stage: OfflineStage,
  limitMs: number,
  action: () => Promise<void>,
  report: () => void = reportAndroidFocus
) {
  const start = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired = false;
  console.info('Offline setup started', stage);
  try {
    await Promise.race([
      action(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          expired = true;
          reject(new Error('timeout'));
        }, limitMs);
      }),
    ]);
    console.info('Offline setup complete', stage, Date.now() - start, 'ms');
  } catch {
    report();
    // Detox errors may contain entered text. Never forward them to CI.
    throw new Error(
      'Offline setup ' +
        stage +
        (expired ? ' timed out' : ' failed') +
        ' after ' +
        (Date.now() - start) +
        ' ms'
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}
