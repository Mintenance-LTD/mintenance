/**
 * Shared E2E test helpers for Mintenance Detox tests.
 *
 * These helpers abstract common sequences (login, navigation, waits)
 * so individual test files stay concise and readable.
 */

import { reportAndroidFocus } from './fresh-install';

// openLogin disables automatic iOS synchronisation for the welcome loop.
// UIKit reports focus and visibility before the navigation or keyboard snapshot stops
// intercepting taps. Allow that transition to finish, then check the actual
// control again. This pause never substitutes for a screen or field assertion.
export async function settleIosTransition() {
  if (device.getPlatform() === 'ios') {
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }
}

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
  fixtureLogin(role, fixture, process.env);
  await openLogin();
  await submitFixtureLogin(role, fixture);
}

export async function submitFixtureLogin(
  role: Role,
  fixture: Fixture = 'standard',
  androidSync: 'restore' | 'already-disabled' = 'restore'
) {
  const { email, password } = fixtureLogin(role, fixture, process.env);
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
    if (androidSync === 'restore') await device.disableSynchronization();
    await submit.tap();
  } else {
    await element(by.id('password-input')).tapReturnKey();
  }

  await finishFirstLaunch(role);
  if (device.getPlatform() === 'android' && androidSync === 'restore') {
    await device.enableSynchronization();
  }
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
  const roleAction = element(by.id('tab-primary-action'));
  const actionLabel = role === 'HOMEOWNER' ? 'Post a job' : 'Find jobs';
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
  // A timeout, unexpected modal or wrong role must still fail acceptance.
  try {
    // Fabric can flatten intermediate views. Assert each real control
    // separately without assuming a particular native ancestor chain.
    await waitFor(element(by.id('home-screen')))
      .toExist()
      .withTimeout(10000);
    await waitFor(element(dashboardHeading())).toBeVisible().withTimeout(10000);
    await waitFor(roleAction).toBeVisible().withTimeout(10000);
    await waitFor(roleAction).toHaveLabel(actionLabel).withTimeout(10000);
  } catch (error) {
    reportAndroidFocus();
    await reportFirstLaunchMarkers();
    throw error;
  }
}

// Diagnose a missing screen separately from one that is mounted but
// obscured. Never log matcher errors, form values or view hierarchies.
async function reportFirstLaunchMarkers() {
  // Only classify a fixed set of app controls in memory. Do not inject
  // identifiers, save native XML or print error objects or arbitrary text.
  try {
    const view = await device.generateViewHierarchyXml();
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
    'primary-action': by.id('tab-primary-action'),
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

// Check the actual accessible title below the status bar, not the
// full-bleed container extending underneath the device safe area.
export function dashboardHeading() {
  return by.id('dashboard-heading');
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
    'Close notifications',
    'Close registration',
    'Close job setup',
    'dashboard-heading',
    'Loading dashboard',
    'Failed to load dashboard',
    'tab-primary-action',
    'Continue',
    'Save Password',
    'Enable',
    'Allow',
    'QuickJob',
    'Post a quick job',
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
  // A full-bleed list extends behind the safe area and tab bar on iOS.
  Jobs: ['Jobs tab', () => by.id('jobs-heading')],
  Messages: ['Messages tab', () => by.label('Search conversations')],
  Profile: ['Profile tab', () => by.id('profile-scroll')],
  Business: ['Business tools tab', () => by.id('business-scroll')],
  Find: ['Find jobs', () => by.label('Open filters')],
  Add: ['Post a job', () => by.text('Post a quick job')],
} as const;

// React Native Android appends accessibilityValue to the label when a
// badge has unread items. Retain the exact tab name in either state.
export function tabButton(tab: keyof typeof tabs) {
  if (tab === 'Add' || tab === 'Find')
    return element(by.id('tab-primary-action'));
  if (tab === 'Profile')
    return element(by.label(/^Profile tab(, [0-9]+ unread)?$/));
  if (tab === 'Messages')
    return element(by.label(/^Messages tab(, [0-9]+ unread)?$/));
  return element(by.label(tabs[tab][0]));
}

export async function navigateToTab(tab: keyof typeof tabs) {
  const [label, destination] = tabs[tab];
  const primary = tab === 'Add' || tab === 'Find';
  const button = tabButton(tab);
  if (primary) await waitFor(button).toHaveLabel(label).withTimeout(10000);
  await waitFor(button).toBeVisible().withTimeout(10000);
  await button.tap();
  // Returning to a scrolled list is valid. Check the heading or
  // the visible portion of the scroll view, without moving the user's scroll position.
  if (tab === 'Jobs') {
    await waitFor(element(by.id('jobs-list')))
      .toExist()
      .withTimeout(15000);
    try {
      await waitFor(element(destination())).toBeVisible().withTimeout(4000);
    } catch {
      await waitFor(element(by.id('jobs-list')))
        .toBeVisible(50)
        .withTimeout(10000);
    }
    return;
  }
  await waitFor(element(destination())).toBeVisible().withTimeout(15000);
}

export async function expectConversationList() {
  // The restored inbox uses filters in place of the old Conversations heading.
  await settleIosTransition();
  const recent = element(by.text('Recent'));
  const older = element(by.text('Older'));
  await waitFor(recent).toBeVisible().withTimeout(10000);
  await waitFor(older).toBeVisible().withTimeout(10000);
  await older.tap();
  const history = element(
    by.text(
      'Conversations inactive for 90 days appear here. Nothing is deleted.'
    )
  );
  await waitFor(history).toBeVisible().withTimeout(10000);
  await recent.tap();
  await waitFor(history).not.toExist().withTimeout(10000);
}

export function paymentHoldControl() {
  // On Android by.label also matches the button's nested Text. Select
  // the labelled control that contains the matching visible message.
  const label = 'Payment on hold';
  const control = by.label(label);
  return element(
    device.getPlatform() === 'android'
      ? control.withDescendant(by.text(label))
      : control
  );
}

export async function expectAssignedJob(fixture: Fixture = 'standard') {
  // Match the accessible card with its location, never its title child.
  const job = element(
    by.label(
      fixture === 'photos'
        ? /^\[QA\] Photo workflow, .+$/
        : /^\[QA\] Staging kitchen tap repair, .+$/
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
  // A native scrollTo('top') on an already stationary iOS scroll view can
  // leave Detox waiting for a scroll-end event that never occurs. Only
  // gesture when we need to find a row, including after returning to Profile.
  if (device.getPlatform() === 'android') await element(scroll).scrollTo('top');
  // Android label matching also includes nested Text nodes. Use the
  // visible row title there. Business tiles combine title and subtitle
  // into a single accessibility label, which cannot match either child.
  const item = element(
    device.getPlatform() === 'android' && list !== 'business-scroll'
      ? by.text(label)
      : by.label(label)
  );
  if (device.getPlatform() === 'ios') {
    let visible = true;
    try {
      await waitFor(item).toBeVisible().withTimeout(1000);
    } catch {
      visible = false;
    }
    if (!visible) {
      // Payment Methods and Escrow are above Settings when returning
      // to a previously scrolled profile.
      if (list === 'profile-scroll' && label !== 'Settings') {
        await element(scroll).swipe('down', 'fast', 0.65);
      }
    }
  }
  await waitFor(item).toBeVisible().whileElement(scroll).scroll(150, 'down');
  await item.tap();
}

export async function openPaymentHistory() {
  await navigateToTab('Profile');
  await openMenuItem('profile-scroll', 'Settings');
  await openMenuItem('settings-scroll', 'Payment History');
  await waitFor(element(by.id('payment-history-back')))
    .toBeVisible()
    .withTimeout(10000);
  await waitFor(element(by.text('Payment history')))
    .toBeVisible()
    .withTimeout(10000);
}

// Wait for the outgoing control to disappear before targeting the next
// screen. Native stacks can briefly expose both screens during a transition.
export async function goBackFrom(
  screen: 'payment-history' | 'settings' | 'escrow' | 'documents'
) {
  const back = element(by.id(screen + '-back'));
  await waitFor(back).toBeVisible().withTimeout(10000);
  await waitFor(back).toHaveLabel('Go back').withTimeout(5000);
  await back.tap();
  await waitFor(back).not.toBeVisible().withTimeout(10000);
  // A popped card can already be off screen while UIKit is completing
  // the transition. The underlying Back button won't take a tap yet.
  await settleIosTransition();
}

export async function returnFromPaymentHistory() {
  await goBackFrom('payment-history');
  await waitFor(element(by.id('settings-scroll')))
    .toBeVisible()
    .withTimeout(10000);
  await backToProfile('settings');
}

export async function backToProfile(from?: 'settings' | 'escrow') {
  if (from) await goBackFrom(from);
  else {
    await settleIosTransition();
    const back = element(by.label('Go back'));
    await waitFor(back).toBeVisible().withTimeout(10000);
    await back.tap();
    await settleIosTransition();
  }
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
