/**
 * Shared E2E test helpers for Mintenance Detox tests.
 *
 * These helpers abstract common sequences (login, navigation, waits)
 * so individual test files stay concise and readable.
 */

export async function openLogin() {
  const signIn = element(by.label('Sign in to an existing account'));
  await waitFor(signIn).toBeVisible().withTimeout(20000);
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

  // Dismiss keyboard before tapping login
  await element(by.id('password-input')).tapReturnKey();

  await element(by.id('login-submit')).tap();

  // Wait for the home screen to appear (indicates successful login)
  await waitFor(element(by.id('home-screen')))
    .toBeVisible()
    .withTimeout(15000);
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

/**
 * Navigate to a bottom tab by its testID or label.
 */
export async function navigateToTab(tabLabel: string) {
  await element(by.text(tabLabel)).tap();
  // Brief pause for navigation animation
  await new Promise((r) => setTimeout(r, 500));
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

/**
 * Navigate to Profile tab and then into a sub-screen by tapping a menu item.
 */
export async function navigateToProfileSubScreen(menuItemText: string) {
  await navigateToTab('Profile');
  await waitFor(element(by.text('Profile').or(element(by.text('Settings')))))
    .toBeVisible()
    .withTimeout(10000);
  await element(by.text(menuItemText)).tap();
  await new Promise((r) => setTimeout(r, 500));
}
