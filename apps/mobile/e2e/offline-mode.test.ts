/**
 * Real disconnection requires the disposable Android emulator. The iOS
 * simulator shares the runner network, so run the same rendering checks
 * there without claiming an offline transition. Never cut off the host.
 */
import { execFileSync } from 'node:child_process';
import { expect } from 'detox';
import { freshInstall, isHostedQASimulator } from './fresh-install';
import {
  dashboardHeading,
  expectAssignedJob,
  loginAsHomeowner,
  loginAsContractor,
  navigateToTab,
} from './helpers';

function hostedAndroid() {
  return (
    device.getPlatform() === 'android' &&
    process.env.GITHUB_ACTIONS === 'true' &&
    process.env.RUNNER_ENVIRONMENT === 'github-hosted' &&
    process.env.EXPO_PUBLIC_ENVIRONMENT === 'staging' &&
    process.env.MINTENANCE_AGENCY_DEVICE_QA === '1' &&
    /^emulator-[0-9]+$/.test(device.id)
  );
}

function airplaneMode(mode?: 'enable' | 'disable') {
  if (!hostedAndroid())
    throw new Error('Expected an isolated staging emulator');
  return execFileSync(
    'adb',
    [
      '-s',
      device.id,
      'shell',
      'cmd',
      'connectivity',
      'airplane-mode',
      ...(mode ? [mode] : []),
    ],
    { encoding: 'utf8', timeout: 10000, stdio: 'pipe' }
  ).trim();
}

let restoreRequired = false;
const offline = () => element(by.text('Offline'));

async function disconnect() {
  if (!hostedAndroid()) {
    if (
      device.getPlatform() === 'android' &&
      process.env.GITHUB_ACTIONS === 'true'
    ) {
      throw new Error(
        'Android offline CI requires a disposable staging emulator'
      );
    }
    console.info(
      'Rendering checks only. Device disconnection needs separate verification.'
    );
    return;
  }
  if (airplaneMode() !== 'disabled')
    throw new Error('Expected the emulator to start online');
  restoreRequired = true;
  await device.disableSynchronization();
  airplaneMode('enable');
  await waitFor(offline()).toBeVisible().withTimeout(20000);
}

async function reconnect() {
  if (!restoreRequired) return;
  airplaneMode('disable');
  await waitFor(offline()).not.toBeVisible().withTimeout(30000);
  await device.enableSynchronization();
  restoreRequired = false;
}

// A failed assertion must never leave the next suite without a connection.
afterAll(reconnect);

describe('Homeowner network changes and cached work', () => {
  beforeAll(async () => {
    await freshInstall();
    await loginAsHomeowner();
  });
  afterAll(reconnect);

  it('opens the dashboard online and loads the job before disconnection', async () => {
    await expect(element(dashboardHeading())).toBeVisible();
    await navigateToTab('Jobs');
    await expectAssignedJob();
    await navigateToTab('Home');
  });

  it('shows the offline indicator on a disconnected staging emulator', async () => {
    await disconnect();
    await expect(element(dashboardHeading())).toBeVisible();
  });

  it('keeps navigation available', async () => {
    for (const tab of ['Jobs', 'Messages', 'Profile', 'Home'] as const)
      await navigateToTab(tab);
  });

  it('keeps the assigned job available', async () => {
    await navigateToTab('Jobs');
    await expectAssignedJob();
  });

  it('keeps the job and offline notice after refresh', async () => {
    if (device.getPlatform() === 'ios') {
      await waitFor(element(by.id('jobs-heading')))
        .toBeVisible()
        .whileElement(by.id('jobs-list'))
        .scroll(120, 'up');
    } else {
      await element(by.id('jobs-list')).scrollTo('top');
    }
    await element(by.id('jobs-list')).swipe('down', 'slow', 0.5);
    if (restoreRequired) await expect(offline()).toBeVisible();
    await expectAssignedJob();
  });

  it('recovers the home dashboard after reconnecting', async () => {
    await reconnect();
    await navigateToTab('Home');
    await expect(offline()).not.toBeVisible();
  });

  // Exercise resume in the same signed-in homeowner session that loaded
  // and refreshed this job. Reinstalling here discards the cache under test.
  it('retains assigned job data when the app resumes', async () => {
    await navigateToTab('Jobs');
    await expectAssignedJob();
    await disconnect();
    await backgroundAndResume();
    if (restoreRequired)
      await waitFor(offline()).toBeVisible().withTimeout(15000);
    await expectAssignedJob();
    await reconnect();
  });
});

describe('Job draft entry without submitting any work', () => {
  beforeAll(async () => {
    await freshInstall();
    await loginAsHomeowner();
  });
  afterAll(reconnect);

  it('opens quick job entry during a network change', async () => {
    await disconnect();
    await navigateToTab('Add');
    await expect(element(by.label('Continue to job details'))).toBeVisible();
  });

  it('keeps draft controls available through reconnection', async () => {
    await reconnect();
    await expect(element(by.label('Continue to job details'))).toBeVisible();
  });
});

describe('Contractor connection indicator', () => {
  beforeAll(async () => {
    await freshInstall();
    await loginAsContractor();
  });
  afterAll(reconnect);

  it('starts online', async () => {
    await expect(element(dashboardHeading())).toBeVisible();
    await expect(offline()).not.toBeVisible();
  });

  it('displays the connection change over a usable dashboard', async () => {
    await disconnect();
    await expect(element(by.label('Jobs tab'))).toBeVisible();
  });

  it('clears the offline state on reconnection', async () => {
    await reconnect();
    await expect(offline()).not.toBeVisible();
  });

  it('can reopen the assigned job list and return home', async () => {
    await navigateToTab('Jobs');
    await expectAssignedJob();
    await navigateToTab('Home');
  });
});

async function backgroundAndResume() {
  if (device.getPlatform() !== 'ios' || !isHostedQASimulator(device.id, process.env)) {
    await device.sendToHome();
    await device.launchApp({ newInstance: false });
    return;
  }

  // The suspended app cannot always reply to Detox's waitForBackground.
  // Switch apps on this disposable simulator, then verify that Mintenance
  // resumed its original process. A crash or a cold launch must fail.
  const launch = (bundle: 'com.mintenance.app' | 'com.apple.Preferences') => {
    const output = execFileSync('xcrun', ['simctl', 'launch', device.id, bundle], {
      encoding: 'utf8', timeout: 20000, stdio: 'pipe',
    });
    const pid = output.trim().match(/: (\d+)$/)?.[1];
    if (!pid) throw new Error('Simulator did not report a process ID');
    return pid;
  };
  const original = launch('com.mintenance.app');
  launch('com.apple.Preferences');
  // Allow the system app switch to finish without querying a suspended app.
  await new Promise((resolve) => setTimeout(resolve, 2500));
  if (launch('com.mintenance.app') !== original)
    throw new Error('Mintenance restarted during the background check');
  await waitFor(element(by.id('jobs-list'))).toExist().withTimeout(10000);
}
