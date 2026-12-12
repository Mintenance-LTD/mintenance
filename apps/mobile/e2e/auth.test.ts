import { expect } from 'detox';
import { freshInstall } from './fresh-install';
import { loginAsHomeowner, loginAsContractor, openLogin } from './helpers';

describe('Public authentication', () => {
  // Start clean even when another suite ran first. These cases never sign in,
  // so restart the process between cases without reinstalling the entire app.
  let firstCase = true;
  beforeEach(async () => {
    if (firstCase) await freshInstall();
    else await device.launchApp({ newInstance: true });
    firstCase = false;
    await openLogin();
  }, 180000);

  it('opens sign in from the launch screen', async () => {
    await expect(element(by.id('login-screen'))).toBeVisible();
    await expect(element(by.id('email-input'))).toBeVisible();
    await expect(element(by.id('password-input'))).toBeVisible();
  });

  it('should show error on invalid credentials', async () => {
    await element(by.id('email-input')).typeText('wrong@example.com');
    await element(by.id('password-input')).typeText('badpassword');
    await element(by.id('password-input')).tapReturnKey();

    await element(by.id('login-submit')).tap();

    // Should show an error banner
    await waitFor(element(by.id('login-error-banner')))
      .toBeVisible()
      .withTimeout(10000);
  });

  it('opens the password reset screen', async () => {
    await element(by.id('forgot-password-link')).tap();
    await waitFor(element(by.text('Reset Password')))
      .toBeVisible()
      .withTimeout(5000);
  });
});

describe('Account authentication', () => {
  beforeEach(async () => {
    await freshInstall();
  }, 180000);

  it('should login as homeowner successfully', async () => {
    await loginAsHomeowner();
    // Verify we landed on the home screen
    await expect(element(by.id('home-screen'))).toBeVisible();
  });

  it('should login as contractor successfully', async () => {
    await loginAsContractor();
    await expect(element(by.id('home-screen'))).toBeVisible();
  });
});
