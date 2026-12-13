/**
 * Shared E2E test helpers for Mintenance Detox tests.
 *
 * These helpers abstract common sequences (login, navigation, waits)
 * so individual test files stay concise and readable.
 */

import { reportAndroidFocus } from './fresh-install';

export async function openLogin() {
  const signIn = element(by.label('Sign in to an existing account'));
  try {
    await waitFor(signIn).toBeVisible().withTimeout(20000);
  } catch (error) {
    reportAndroidFocus();
    throw error;
  }
  await signIn.tap();
  await waitFor(element(by.id('login-screen')))
    .toBeVisible()
    .withTimeout(10000);
}

// These fixtures belong to the Detox test process, never the Expo bundle.
// Fail before entering credentials if a staging role has not been provisioned.
async function loginAs(role: 'HOMEOWNER' | 'CONTRACTOR') {
  const email = (
    role === 'HOMEOWNER'
      ? process.env.MOBILE_E2E_HOMEOWNER_EMAIL
      : process.env.MOBILE_E2E_CONTRACTOR_EMAIL
  )?.trim();
  const password =
    role === 'HOMEOWNER'
      ? process.env.MOBILE_E2E_HOMEOWNER_PASSWORD
      : process.env.MOBILE_E2E_CONTRACTOR_PASSWORD;
  if (!email || !password) {
    throw new Error(`Missing staging fixture for ${role}. See e2e/README.md.`);
  }

  await openLogin();

  await element(by.id('email-input')).clearText();
  await element(by.id('email-input')).typeText(email);

  await element(by.id('password-input')).clearText();
  await element(by.id('password-input')).typeText(password);

  // Signed-in dashboards start recurring timers and animations. On iOS,
  // waiting for global idleness can block the first visible prompt forever.
  // Use bounded element waits for this process. Each suite starts a new one.
  if (device.getPlatform() === 'ios') {
    await device.disableSynchronization();
  }
  await element(by.id('password-input')).tapReturnKey();

  await finishFirstLaunch(role);
}

// Each fresh install can show a sequence of optional onboarding modals.
// Use only the UI's explicit deferral actions. Never grant a permission,
// enroll biometrics, start a job or change the fixture's verification state.
async function finishFirstLaunch(role: 'HOMEOWNER' | 'CONTRACTOR') {
  const skipIntro = element(by.id('onboarding-skip'));
  const defer = element(
    by.label(
      /^(Skip onboarding|Skip for now|Skip setup for now|Not now|Remind me later|Explore the app first)$/
    )
  );
  const declineBiometrics = element(by.text('Not Now'));
  const roleAction = element(
    by.label(role === 'HOMEOWNER' ? 'Post a job' : 'Find jobs')
  );
  const deadline = Date.now() + 45000;
  let transitionRetries = 0;
  let settled = false;
  let dismissed = 0;
  while (Date.now() < deadline && dismissed < 15) {
    if (await visibleWithin(element(by.id('login-error-banner')), 300)) {
      throw new Error(`Sign-in failed for ${role} on the login screen`);
    }
    const prompt = (await visibleWithin(skipIntro, 500))
      ? skipIntro
      : (await visibleWithin(defer, 600))
        ? defer
        : (await visibleWithin(declineBiometrics, 400))
          ? declineBiometrics
          : null;
    if (!prompt) {
      const ready = await visibleWithin(roleAction, 750);
      if (settled && ready) break;
      settled = ready;
      continue;
    }
    settled = false;
    try {
      await prompt.tap();
    } catch (error) {
      // During presentation UIKit can paint a button before it can receive
      // touches. Re-evaluate the visible prompt instead of tapping a coordinate.
      if (
        device.getPlatform() !== 'ios' ||
        !String(error).includes('View is not hittable at its visible point') ||
        transitionRetries >= 4
      )
        throw error;
      transitionRetries++;
      await new Promise((resolve) => setTimeout(resolve, 500));
      continue;
    }
    transitionRetries = 0;
    dismissed++;
    // Let the dismissed native modal leave before looking for the next
    // deferral. Consecutive steps can share exactly the same label.
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  console.info(
    `First launch for ${role} deferred ${dismissed} optional prompts`
  );
  if (!settled) {
    reportAndroidFocus();
    await reportFirstLaunchMarkers();
  }
  // A timeout, unexpected modal or wrong role must still fail acceptance.
  await waitFor(element(by.id('home-screen')))
    .toBeVisible()
    .withTimeout(10000);
  await waitFor(roleAction).toBeVisible().withTimeout(10000);
}

// Diagnose a missing screen separately from one that is mounted but
// obscured. Never log matcher errors, form values or view hierarchies.
async function reportFirstLaunchMarkers() {
  const markers = {
    'login-screen': by.id('login-screen'),
    'login-error-banner': by.id('login-error-banner'),
    'onboarding-skip': by.id('onboarding-skip'),
    'home-screen': by.id('home-screen'),
    'homeowner-action': by.label('Post a job'),
    'contractor-action': by.label('Find jobs'),
    'screen-error': by.text('Screen Error'),
    'app-error': by.text('Oops! Something went wrong'),
  };
  for (const [name, matcher] of Object.entries(markers)) {
    const target = element(matcher);
    try {
      await waitFor(target).toExist().withTimeout(300);
    } catch {
      continue;
    }
    const status = (await visibleWithin(target, 350))
      ? 'visible'
      : 'mounted only';
    console.info(`First launch marker: ${name} (${status})`);
  }
}

async function visibleWithin(
  target: Detox.IndexableNativeElement,
  timeout: number
) {
  try {
    await waitFor(target).toBeVisible().withTimeout(timeout);
    return true;
  } catch {
    return false;
  }
}

/**
 * Log in as the test homeowner.
 */
export async function loginAsHomeowner() {
  await loginAs('HOMEOWNER');
}

/**
 * Log in as the test contractor.
 */
export async function loginAsContractor() {
  await loginAs('CONTRACTOR');
}

const tabs = {
  Home: ['Home tab', () => by.id('home-screen')],
  Jobs: ['Jobs tab', () => by.id('jobs-screen')],
  Messages: ['Messages tab', () => by.label('Search conversations')],
  Profile: ['Profile tab', () => by.id('profile-scroll')],
  Business: ['Business tools tab', () => by.id('business-scroll')],
  Find: ['Find jobs', () => by.label('Open filters')],
  Add: ['Post a job', () => by.text('What maintenance do you need?')],
} as const;

export async function navigateToTab(tab: keyof typeof tabs) {
  const [label, destination] = tabs[tab];
  await waitFor(element(by.label(label)))
    .toBeVisible()
    .withTimeout(10000);
  await element(by.label(label)).tap();
  await waitFor(element(destination())).toBeVisible().withTimeout(15000);
}

export async function expectAssignedJob() {
  const job = element(by.label(/^\[QA\] Staging kitchen tap repair(,.*)?$/));
  await waitFor(job).toExist().withTimeout(15000);
  await waitFor(job)
    .toBeVisible()
    .whileElement(by.id('jobs-list'))
    .scroll(140, 'down');
  return job;
}

export async function openMenuItem(
  list: 'profile-scroll' | 'settings-scroll' | 'business-scroll',
  label: string
) {
  const scroll = by.id(list);
  await waitFor(element(scroll)).toBeVisible().withTimeout(10000);
  await element(scroll).scrollTo('top');
  const item = element(by.label(label));
  await waitFor(item).toBeVisible().whileElement(scroll).scroll(150, 'down');
  await item.tap();
}

export async function openPaymentHistory() {
  await navigateToTab('Profile');
  await openMenuItem('profile-scroll', 'Settings');
  await openMenuItem('settings-scroll', 'Payment History');
  await waitFor(element(by.text('Payment history')))
    .toBeVisible()
    .withTimeout(10000);
}

export async function backToProfile() {
  await element(by.label('Go back')).tap();
  await waitFor(element(by.id('profile-scroll')))
    .toBeVisible()
    .withTimeout(10000);
}

/**
 * Tap a text element with fallback to an alternative label.
 * Useful when button text varies between builds or locales.
 */
export async function tapText(primary: string, fallback?: string) {
  try {
    await element(by.text(primary)).tap();
  } catch {
    if (fallback) {
      await element(by.text(fallback)).tap();
    } else {
      throw new Error(`Could not find element with text "${primary}"`);
    }
  }
}

/**
 * Wait for any visible element matching the given text.
 * Returns true if found within the timeout, false otherwise.
 */
export async function waitForText(
  text: string,
  timeout = 10000
): Promise<boolean> {
  try {
    await waitFor(element(by.text(text)))
      .toBeVisible()
      .withTimeout(timeout);
    return true;
  } catch {
    return false;
  }
}
