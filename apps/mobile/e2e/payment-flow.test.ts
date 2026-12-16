// Use synthetic accounts with no saved methods, payment records or escrow.
// Verify native PaymentSheet initialization without presenting or confirming a payment.
import { expect } from 'detox';
import { freshInstall } from './fresh-install';
import {
  backToProfile,
  loginAsHomeowner,
  loginAsContractor,
  navigateToTab,
  openMenuItem,
  openPaymentHistory,
} from './helpers';

describe('Payment Flow - Homeowner', () => {
  beforeAll(async () => {
    await freshInstall();
    await loginAsHomeowner();
  });

  describe('Payment history', () => {
    it('opens history from Profile via Settings', async () => {
      await openPaymentHistory();
    });
    it('offers filters for all payment states', async () => {
      for (const label of ['All', 'Completed', 'Pending', 'Refunded']) {
        await expect(element(by.text(label))).toBeVisible();
      }
    });
    it('reports that this staging account has no payments', async () => {
      await expect(element(by.text('No payments yet'))).toBeVisible();
    });
    it('changes the active filter and restores All', async () => {
      for (const filter of ['pending', 'completed', 'refunded', 'all']) {
        await element(by.id('payment-filter-' + filter)).tap();
        await expect(
          element(by.id('payment-filter-' + filter + '-selected'))
        ).toBeVisible();
      }
    });
    it('returns to the profile via Settings', async () => {
      await element(by.id('payment-history-back')).tap();
      await waitFor(element(by.id('settings-scroll')))
        .toBeVisible()
        .withTimeout(10000);
      await backToProfile();
    });
  });

  describe('Add payment method', () => {
    it('opens the saved cards screen', async () => {
      await openMenuItem('profile-scroll', 'Payment Methods');
      await waitFor(element(by.text('Your Cards')))
        .toBeVisible()
        .withTimeout(10000);
    });
    it('shows the empty state after the card lookup succeeds', async () => {
      await waitFor(element(by.text('No cards saved yet')))
        .toBeVisible()
        .withTimeout(15000);
    });
    it('opens payment setup', async () => {
      await element(by.text('Add New Card')).tap();
      await waitFor(element(by.text('Add payment method')))
        .toBeVisible()
        .withTimeout(10000);
    });
    it('explains where bank details go', async () => {
      await expect(
        element(by.text(/^Card or UK Direct Debit .+stay with Stripe.+/))
      ).toBeVisible();
    });
    it('waits for Stripe to initialize the native sheet', async () => {
      await waitFor(element(by.id('payment-method-continue')))
        .toBeVisible()
        .withTimeout(30000);
    });
    it('can return without saving a payment method', async () => {
      await element(by.label('Go back')).tap();
      await waitFor(element(by.text('Your Cards'))).toBeVisible().withTimeout(10000);
      await waitFor(element(by.text('No cards saved yet')))
        .toBeVisible()
        .withTimeout(10000);
    });
    it('goes back to the homeowner profile', async () => {
      await backToProfile();
    });
  });

  describe('Escrow Dashboard', () => {
    it('opens homeowner escrow from the profile', async () => {
      await openMenuItem('profile-scroll', 'Escrow Dashboard');
      await waitFor(
        element(by.text('Money you have set aside for your contractors.'))
      )
        .toBeVisible()
        .withTimeout(15000);
    });
    it('shows the held balance summary', async () => {
      await expect(
        element(by.text('No confirmed funds currently held.'))
      ).toBeVisible();
    });
    it('returns to the profile', async () => {
      await backToProfile();
    });
  });
});

describe('Payment Flow - Contractor Escrow View', () => {
  beforeAll(async () => {
    await freshInstall();
    await loginAsContractor();
  });
  it('opens the contractor business hub', async () => {
    await navigateToTab('Business');
  });
  it('shows contractor-specific escrow from Business', async () => {
    await openMenuItem('business-scroll', 'Escrow: Held payments');
    await waitFor(element(by.text('Money customers have set aside for you.')))
      .toBeVisible()
      .withTimeout(15000);
  });
  it('shows the undisputed balance summary', async () => {
    await waitFor(element(by.text(/^(Held · not disputed|HELD · NOT DISPUTED)$/))).toBeVisible().withTimeout(10000);
    await expect(
      element(by.text('No confirmed funds currently held.'))
    ).toBeVisible();
  });
});
