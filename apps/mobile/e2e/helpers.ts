/**
 * Shared E2E test helpers for Mintenance Detox tests.
 *
 * These helpers abstract common sequences (login, navigation, waits)
 * so individual test files stay concise and readable.
 */

import { reportAndroidFocus } from './fresh-install';

export async function openLogin() {
  // The welcome screen also runs recurring animations. Poll its actual
  // controls instead of waiting for an idle animation queue on a cold boot.
  if (device.getPlatform() === 'ios') await device.disableSynchronization();
  const signIn = element(by.label('Sign in to an existing account'));
  try {
    await waitFor(signIn).toBeVisible().withTimeout(90000);
  } catch (error) {
    reportAndroidFocus();
    throw error;
  }
  await signIn.tap();
  for (const id of ['login-screen', 'email-input', 'password-input']) {
    await waitFor(element(by.id(id)))
      .toBeVisible()
      .withTimeout(20000);
  }
}

// These fixtures belong to the Detox test process, never the Expo bundle.
// Fail before entering credentials if a staging role has not been provisioned.
type Role = 'HOMEOWNER' | 'CONTRACTOR';
type Fixture = 'standard' | 'photos';

export function fixtureLogin(
  role: Role,
  fixture: Fixture,
  env: NodeJS.ProcessEnv
) {
  const name = fixture === 'photos' ? 'PHOTO_' + role : role;
  const email = env['MOBILE_E2E_' + name + '_EMAIL']?.trim();
  const password = env['MOBILE_E2E_' + name + '_PASSWORD'];
  if (!email || !password?.trim()) {
    throw new Error(`Missing staging fixture for ${name}. See e2e/README.md.`);
  }
  if (
    fixture === 'photos' &&
    ['HOMEOWNER', 'CONTRACTOR'].some(
      (other) =>
        env['MOBILE_E2E_' + other + '_EMAIL']?.trim().toLowerCase() ===
        email.toLowerCase()
    )
  )
    throw new Error('Photo fixtures must be separate from payment accounts');
  return { email, password };
}

async function loginAs(role: Role, fixture: Fixture) {
  const { email, password } = fixtureLogin(role, fixture, process.env);

  await openLogin();

  await element(by.id('email-input')).clearText();
  await element(by.id('email-input')).typeText(email);

  await element(by.id('password-input')).clearText();
  await element(by.id('password-input')).typeText(password);

  // On Android, the dashboard starts recurring work as soon as Auth
  // resolves. Poll the rendered controls, independent of network idleness.
  if (device.getPlatform() === 'android') {
    const submit = element(by.id('login-submit'));
    await waitFor(submit)
      .toBeVisible()
      .whileElement(by.id('sign-in-scroll'))
      .scroll(100, 'down');
    await device.disableSynchronization();
    await submit.tap();
  } else {
    await element(by.id('password-input')).tapReturnKey();
  }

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
    primaryAction(role === 'HOMEOWNER' ? 'Post a job' : 'Find jobs')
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
  await waitFor(element(dashboardHeading())).toBeVisible().withTimeout(10000);
  await waitFor(roleAction).toBeVisible().withTimeout(10000);
  if (device.getPlatform() === 'android') await device.enableSynchronization();
}

// Diagnose a missing screen separately from one that is mounted but
// obscured. Never log matcher errors, form values or view hierarchies.
async function reportFirstLaunchMarkers() {
  // Only classify a fixed set of app controls in memory. Do not inject
  // identifiers, save native XML or print error objects or arbitrary text.
  try {
    const view = await device.generateViewHierarchyXml();
    console.info('Native view counts', JSON.stringify(structure(view)));
    console.info(
      'Dashboard controls',
      visibleControls(view).join(',') || 'none'
    );
  } catch {
    console.info('Dashboard controls unavailable');
  }
  const markers = {
    'login-screen': by.id('login-screen'),
    'login-error-banner': by.id('login-error-banner'),
    'onboarding-skip': by.id('onboarding-skip'),
    'home-screen': by.id('home-screen'),
    'homeowner-action': primaryAction('Post a job'),
    'contractor-action': primaryAction('Find jobs'),
    heading: by.id('dashboard-heading'),
    'home-scroll': by.id('home-scroll-view'),
    alert: by.id('active-alert'),
    'home-tab': by.label('Home tab'),
    'jobs-tab': by.label('Jobs tab'),
    dismiss: by.text('OK'),
    welcome: by.label('Sign in to an existing account'),
    'screen-error': by.text('Screen Error'),
    'app-error': by.text('Oops! Something went wrong'),
  };
  for (const [name, matcher] of Object.entries(markers)) {
    const target = element(matcher);
    // Only report static marker names and booleans. Native attributes
    // can contain credentials and user data, even in a staging build.
    try {
      const attrs = await target.getAttributes();
      console.info(
        'Native marker',
        name,
        'elements' in attrs ? 'multiple' : attrs.visible ? 'visible' : 'covered'
      );
    } catch (error) {
      if (name === 'home-screen') {
        const message = String(error);
        console.info(
          'Dashboard lookup',
          /multiple|ambiguous/i.test(message)
            ? 'multiple'
            : /not found|cannot find|no views|no elements|no matching/i.test(
                  message
                )
              ? 'absent'
              : 'unavailable'
        );
      }
    }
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

export function structure(xml: string) {
  const kinds = [
    'ReactRootView',
    'ReactViewGroup',
    'ReactTextView',
    'ReactEditText',
    'ReactModalHostView',
    'DecorView',
    'TextView',
    'WebView',
    'Button',
    'ScreenStack',
    'Screen',
    'ScrollView',
    'RCTViewComponentView',
    'UIView',
    'UIWindow',
  ];
  return Object.fromEntries(
    kinds.map((kind) => [kind, xml.split('<' + kind + ' ').length - 1])
  );
}

function primaryAction(label: string) {
  // The contractor shortcut and its visible caption both say Find jobs.
  return by.id('tab-primary-action').and(by.label(label));
}

// A large scrolling parent may be considered occluded even when the
// dashboard is usable. Match the on-screen header inside the real dashboard.
export function dashboardHeading() {
  return by.id('dashboard-heading').withAncestor(by.id('home-screen'));
}

export function visibleControls(xml: string) {
  return [
    'login-screen',
    'login-submit',
    'login-error-banner',
    'home-screen',
    'home-scroll-view',
    'Home tab',
    'Jobs tab',
    'Post a job',
    'Find jobs',
    'active-alert',
    'Skip onboarding',
    'Skip for now',
    'Not now',
    'Not Now',
    'Take a quick tour',
    'Verify your email',
    'Verification code',
    'Try again',
    'Retry',
    'Screen Error',
    'Something went wrong',
    'Cancel',
    'Close',
    'Close Password',
    'Close dialog',
    'Close sheet',
    'Close bottom sheet',
    'Close popup',
    'Close alert',
    'Close window',
    'Close ad',
    'Close chat',
    'Close navigation',
    'Close panel',
    'Close application',
    'Close registration',
    'Close notifications',
    'Close job setup',
    'Close document',
    'Close support',
    'Close app',
    'Close modal',
    'Close drawer',
    'Close menu',
    'dashboard-heading',
    'Loading dashboard',
    'Failed to load dashboard',
    'tab-primary-action',
    'Mintenance',
    'Search',
    'Welcome',
    'Login',
    'ReactRootView',
    'MainActivity',
    'AppCompat',
    'DevMenu',
    'Password',
    'Where',
    'When',
    'What',
    'Back',
    'Next',
    'Feedback',
    'Save',
    'PopupWindow',
    'Save password',
    'android.view',
    'com.android.internal',
    'androidx.',
    'com.facebook.react',
    'com.swmansion.',
    'expo.modules.',
    'com.google.android',
    'autofill',
    'Autofill',
    'ViewGroup',
    'Close button',
    'CloseButton',
    'Close this',
    'Permission',
    'Select',
    'Dismiss',
    'Reminder',
    'Later',
    'Troubleshoot',
    'ReactNative',
    'Error',
    'Network',
    'Biometric',
    'saved',
    'Help',
    'Don’t save',
    'Never',
    'Got it',
    'Learn more',
    'Payment',
    'View All',
    'Terms',
    'Privacy',
    'Sign in',
    'Set up',
    'No thanks',
    'ScreenStack',
    'Sign out',
    'Contact',
    'Maintenance',
    'Update',
    'Continue',
    'Save Password',
    'Enable',
    'Allow',
    'QuickJob',
    'What maintenance do you need?',
    'Forgot your password',
    'Dismiss suggestion',
    'ActivityIndicator',
    'ProgressBar',
    'SplashScreen',
    'RCTModalHostView',
    'Dialog',
    'Alert',
    'Keyboard',
    'Toast',
  ].filter((known) => xml.includes(known));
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
export async function loginAsHomeowner(fixture: Fixture = 'standard') {
  await loginAs('HOMEOWNER', fixture);
}

/**
 * Log in as the test contractor.
 */
export async function loginAsContractor(fixture: Fixture = 'standard') {
  await loginAs('CONTRACTOR', fixture);
}

const tabs = {
  Home: ['Home tab', dashboardHeading],
  Jobs: ['Jobs tab', () => by.id('jobs-screen')],
  Messages: ['Messages tab', () => by.label('Search conversations')],
  Profile: ['Profile tab', () => by.id('profile-scroll')],
  Business: ['Business tools tab', () => by.id('business-scroll')],
  Find: ['Find jobs', () => by.label('Open filters')],
  Add: ['Post a job', () => by.text('What maintenance do you need?')],
} as const;

export async function navigateToTab(tab: keyof typeof tabs) {
  const [label, destination] = tabs[tab];
  const button = element(
    tab === 'Add' || tab === 'Find' ? primaryAction(label) : by.label(label)
  );
  await waitFor(button).toBeVisible().withTimeout(10000);
  await button.tap();
  await waitFor(element(destination())).toBeVisible().withTimeout(15000);
}

export async function expectAssignedJob(fixture: Fixture = 'standard') {
  const job = element(
    by.label(
      fixture === 'photos'
        ? /^\[QA\] Photo workflow(,.*)?$/
        : /^\[QA\] Staging kitchen tap repair(,.*)?$/
    )
  );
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
