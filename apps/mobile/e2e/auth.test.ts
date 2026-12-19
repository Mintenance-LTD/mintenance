import { expect } from 'detox';
import { freshInstall } from './fresh-install';
import {
  dashboardHeading,
  loginAsHomeowner,
  loginAsContractor,
  openLogin,
} from './helpers';

// openLogin disables automatic iOS synchronisation for the welcome loop.
// UIKit reports focus and visibility before its keyboard snapshot stops
// intercepting taps. Allow that transition to finish, then check the actual
// control again. This pause never substitutes for a screen or field assertion.
async function settleIosTransition() {
  if (device.getPlatform() === 'ios') {
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }
}

describe('Public authentication', () => {
  // Start clean even when another suite ran first. These cases never sign in,
  // so restart the process between cases without reinstalling the entire app.
  let firstCase = true;
  beforeEach(async () => {
    if (firstCase) await freshInstall();
    else await device.launchApp({ newInstance: true });
    firstCase = false;
    await openLogin();
    await settleIosTransition();
  }, 360000);

  it('opens sign in from the launch screen', async () => {
    await expect(element(by.id('login-screen'))).toBeVisible();
    await expect(element(by.id('email-input'))).toBeVisible();
    await expect(element(by.id('password-input'))).toBeVisible();
  });

  it('should show error on invalid credentials', async () => {
    await element(by.id('email-input')).typeText('wrong@example.com');
    await element(by.id('password-input')).typeText('badpassword');
    await element(by.id('password-input')).tapReturnKey();

    // Should show an error banner
    await waitFor(element(by.id('login-error-banner')))
      .toBeVisible()
      .withTimeout(10000);
  });

  // Exercise keyboard events and whole-value input independently. A
  // successful replacement never satisfies the typing requirement.
  it.each(['typing', 'replacement'] as const)(
    'keeps the masked registration fields distinct and rejects a breached password via %s',
    async (mode) => {
      if (
        process.env.EXPO_PUBLIC_ENVIRONMENT !== 'staging' ||
        process.env.MINTENANCE_AGENCY_DEVICE_QA !== '1'
      ) {
        throw new Error('Registration acceptance requires isolated staging');
      }
      const field = (id: string) => element(by.id(id));
      const reveal = async (id: string, list = 'registration-scroll') => {
        await waitFor(field(id)).toExist().withTimeout(15000);
        await waitFor(field(id))
          .toBeVisible()
          .whileElement(by.id(list))
          .scroll(120, 'down');
      };
      await reveal('open-registration', 'sign-in-scroll');
      await field('open-registration').tap();
      await waitFor(field('registration-scroll'))
        .toBeVisible()
        .withTimeout(15000);
      // Sign-in may still be mounted underneath registration on iOS.
      const email = field('registration-email-input');
      const password = field('registration-password-input');
      const confirm = field('confirm-password-input');
      await settleIosTransition();
      await waitFor(email).toBeVisible().withTimeout(10000);
      await email.typeText('simulator@example.invalid');
      await settleIosTransition();
      if (mode === 'typing' && device.getPlatform() === 'ios') {
        await reveal('registration-password-input');
        await password.tap();
      } else await email.tapReturnKey();
      await waitFor(password).toBeFocused().withTimeout(5000);
      await settleIosTransition();
      // Public breach example, never an account credential. Verify the
      // component received it without toggling secure entry or reading it.
      const typeExample = async (target: typeof password) => {
        // Each case starts with a fresh form. An extra clear action can
        // re-enter the secure editor and change its selection on iOS.
        await waitFor(target).toBeFocused().withTimeout(10000);
        if (mode === 'replacement') {
          await target.replaceText('Password1!');
        } else if (device.getPlatform() === 'ios') {
          // Keep the keyboard in the same editor as it switches from
          // uppercase to lowercase, numbers and punctuation. Each action
          // types actual keys. A replacement must never satisfy this case.
          for (const [part, count] of [
            ['P', 1],
            ['assword', 3],
            ['1', 4],
            ['!', 5],
          ] as const) {
            await expect(target).toBeFocused();
            await target.typeText(part);
            if (target === password && count < 5) {
              const progress = element(
                by.text(
                  new RegExp('^' + count + ' of 5 password requirements met')
                )
              );
              try {
                await waitFor(progress).toExist().withTimeout(3000);
                console.info('Registration meter reached rule count', count);
              } catch {
                // Capture all stages before the mandatory final check.
                console.info('Registration meter missed rule count', count);
              }
            } else {
              await settleIosTransition();
            }
          }
        } else {
          await target.typeText('Password1!');
        }
      };
      await reveal('registration-password-input');
      await typeExample(password);
      if (mode === 'typing' && device.getPlatform() === 'ios') {
        // Check the public meter on both sides of the focus handoff. No
        // typed text, secure field attributes or screenshots in diagnostics.
        try {
          await waitFor(element(by.text(/.*Format requirements met.*/)))
            .toExist()
            .withTimeout(5000);
          console.info('Registration meter ready before Next');
        } catch {
          console.info('Registration meter incomplete before Next');
        }
        await expect(password).toBeFocused();
      }
      await password.tapReturnKey();
      await waitFor(confirm).toBeFocused().withTimeout(5000);
      await settleIosTransition();
      let meterError: unknown;
      try {
        // Inspect the actual strength message. An updated native Text node
        // may still expose the test ID it had on the first keystroke.
        await waitFor(element(by.text(/.*Format requirements met.*/)))
          .toExist()
          .withTimeout(10000);
      } catch (error) {
        // Classify only the public rule message. Never read or log input.
        const incomplete = element(
          by.text(/.*of 5 password requirements met.*/)
        );
        try {
          await waitFor(incomplete).toExist().withTimeout(3000);
          console.info('Registration meter shows incomplete format');
          for (const rule of [
            '8 characters',
            'uppercase',
            'lowercase',
            'number',
            'symbol',
          ]) {
            try {
              await waitFor(
                element(by.text(new RegExp('.*Still needed.*' + rule + '.*')))
              )
                .toExist()
                .withTimeout(500);
              console.info('Registration requirement missing', rule);
            } catch {
              // Only log recognised validation messages.
            }
          }
        } catch {
          console.info('Registration meter message missing');
        }
        // Continue the synthetic flow to distinguish a stale meter from
        // actual form validation. A missed rule still fails acceptance.
        meterError = error;
      }
      await reveal('confirm-password-input');
      await typeExample(confirm);
      await confirm.tapReturnKey();
      await settleIosTransition();
      await reveal('terms-checkbox');
      await field('terms-checkbox').tap();
      const next = async () => {
        await reveal('register-button');
        await field('register-button').tap();
      };
      await next();
      try {
        await waitFor(field('first-name-input')).toExist().withTimeout(10000);
      } catch (error) {
        // Only classify known public validation messages. No field values,
        // screenshots or view hierarchies are needed to diagnose a failure.
        for (const [kind, message] of [
          ['length', 'Must be at least 8 characters'],
          ['confirmation', 'Passwords do not match'],
          ['terms', 'Please accept the terms and conditions'],
          ['email', 'Please enter a valid email'],
          ['empty', 'Password is required'],
        ]) {
          try {
            await waitFor(element(by.text(message)).atIndex(0))
              .toExist()
              .withTimeout(500);
            console.info('Registration validation blocked on', kind);
          } catch {
            // An absent message is expected for unrelated rules.
          }
        }
        throw error;
      }
      await field('registration-scroll').scrollTo('top');
      await field('first-name-input').typeText('Synthetic');
      await field('first-name-input').tapReturnKey();
      await field('last-name-input').typeText('Fixture');
      await field('last-name-input').tapReturnKey();
      await next();
      await waitFor(field('phone-input')).toExist().withTimeout(10000);
      await next();
      await waitFor(field('register-error-banner'))
        .toExist()
        .withTimeout(35000);
      await field('registration-scroll').scrollTo('top');
      await waitFor(element(by.text(/.*appeared in a data breach.*/)))
        .toBeVisible()
        .withTimeout(10000);
      await expect(field('register-success-banner')).not.toExist();
      if (meterError) throw meterError;
    }
  );

  it('opens the password reset screen', async () => {
    const resetLink = element(by.id('forgot-password-link'));
    await waitFor(resetLink).toBeVisible().withTimeout(10000);
    await resetLink.tap();
    await waitFor(element(by.text('Reset Password')))
      .toBeVisible()
      .withTimeout(15000);
  });
});

describe('Account authentication', () => {
  beforeEach(async () => {
    await freshInstall();
  }, 360000);

  it('should login as homeowner successfully', async () => {
    await loginAsHomeowner();
    // Verify we landed on the home screen
    await expect(element(dashboardHeading())).toBeVisible();
  });

  it('should login as contractor successfully', async () => {
    await loginAsContractor();
    await expect(element(dashboardHeading())).toBeVisible();
  });
});
