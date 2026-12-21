import { expect } from 'detox';
import { freshInstall, reportAndroidFocus } from './fresh-install';
import {
  dashboardHeading,
  backToProfile,
  expectAssignedJob,
  loginAsHomeowner,
  loginAsContractor,
  navigateToTab,
  tabButton,
  openMenuItem,
  openPaymentHistory,
  returnFromPaymentHistory,
  goBackFrom,
  settleIosTransition,
} from './helpers';

describe('Tab Navigation', () => {
  beforeAll(async () => {
    await freshInstall();
    await loginAsHomeowner();
  });

  it('renders each homeowner tab', async () => {
    for (const tab of ['Home', 'Jobs', 'Messages', 'Profile'] as const) {
      await navigateToTab(tab);
    }
  });

  it('returns to Home from each tab', async () => {
    for (const tab of ['Profile', 'Messages', 'Jobs'] as const) {
      await navigateToTab(tab);
      await navigateToTab('Home');
    }
  });

  it('handles rapid tab switching', async () => {
    for (const tab of [
      'Jobs',
      'Home',
      'Messages',
      'Profile',
      'Jobs',
      'Home',
    ] as const) {
      await tabButton(tab).tap();
    }
    await waitFor(element(dashboardHeading())).toBeVisible().withTimeout(10000);
  });

  it('opens the quick job modal', async () => {
    await navigateToTab('Add');
    await expect(element(by.label('Continue to job details'))).toBeVisible();
  });
});

describe('Profile Sub-Screen Navigation', () => {
  beforeAll(async () => {
    await freshInstall();
    await loginAsHomeowner();
  });

  it('opens the profile', async () => {
    await navigateToTab('Profile');
  });

  it('navigates to payment history through Settings and back', async () => {
    await openPaymentHistory();
    await returnFromPaymentHistory();
  });

  it('navigates to escrow and back', async () => {
    await openMenuItem('profile-scroll', 'Escrow Dashboard');
    await waitFor(
      element(by.text('Money you have set aside for your contractors.'))
    )
      .toBeVisible()
      .withTimeout(15000);
    await backToProfile('escrow');
  });

  it('returns to Home from a nested screen', async () => {
    await openPaymentHistory();
    await returnFromPaymentHistory();
    await navigateToTab('Home');
  });
});

describe('Contractor Tab Navigation', () => {
  beforeAll(async () => {
    await freshInstall();
    await loginAsContractor();
  });

  it('renders the contractor tabs, including Business', async () => {
    for (const tab of [
      'Home',
      'Jobs',
      'Messages',
      'Profile',
      'Business',
    ] as const) {
      await navigateToTab(tab);
    }
  });

  it('opens Documents from Business and returns', async () => {
    await navigateToTab('Business');
    await openMenuItem('business-scroll', 'Documents: Files & certs');
    await waitFor(element(by.id('documents-back')))
      .toBeVisible()
      .withTimeout(10000);
    await waitFor(element(by.text('Documents')))
      .toBeVisible()
      .withTimeout(10000);
    await goBackFrom('documents');
    await waitFor(element(by.id('business-scroll')))
      .toBeVisible()
      .withTimeout(10000);
  });

  it('returns to Home from the contractor profile', async () => {
    await navigateToTab('Profile');
    await navigateToTab('Home');
  });
  // Maps can keep animating in a retained tab. End the process after
  // this final case so the next suite starts with a clean event loop.
  it('shows the assigned job and opens the work map', async () => {
    await navigateToTab('Jobs');
    await expectAssignedJob();
    if (device.getPlatform() === 'android')
      await device.disableSynchronization();
    try {
      await navigateToTab('Find');
      // Wait for a resolved marketplace response. The floating header has
      // transparent space over the native iOS map. Assert its visible result
      // count there. Loading, error and verification screens cannot match.
      if (device.getPlatform() === 'ios') {
        await waitFor(element(by.text(/^All trades · [0-9]+ jobs?$/)))
          .toBeVisible()
          .withTimeout(30000);
      } else {
        await waitFor(element(by.id('discovery-results-ready')))
          .toBeVisible()
          .withTimeout(30000);
      }
      await waitFor(element(by.id('discover-heading')))
        .toBeVisible()
        .withTimeout(15000);
      await settleIosTransition();
      const filters = element(by.label('Open filters'));
      // Use Detox's standard visibility for the round iOS controls and
      // require real taps to open and dismiss the filter sheet.
      const buttonVisibility = device.getPlatform() === 'android' ? 100 : 75;
      await waitFor(filters).toBeVisible(buttonVisibility).withTimeout(10000);
      await filters.tap();
      try {
        await waitFor(element(by.text('Filter jobs')))
          .toBeVisible()
          .withTimeout(10000);
      } catch (error) {
        reportAndroidFocus();
        throw error;
      }
      // Synchronisation is off for maps. UIKit exposes the header before
      // the sheet has finished sliding in and can receive a close tap.
      await settleIosTransition();
      const close = element(by.label('Close filters'));
      await waitFor(close).toBeVisible(100).withTimeout(10000);
      await close.tap();
      await waitFor(element(by.text('Filter jobs')))
        .not.toBeVisible()
        .withTimeout(10000);
      await settleIosTransition();
      const title = element(by.id('discover-heading'));
      await waitFor(title).toBeVisible().withTimeout(15000);
      // UIKit exposes the search field and its placeholder with the same label.
      const search = element(by.label('Search jobs or trades'));
      await waitFor(device.getPlatform() === 'ios' ? search.atIndex(0) : search)
        .toBeVisible()
        .withTimeout(10000);
      await expect(element(by.label('Open filters'))).toBeVisible();
      await navigateToTab('Home');
    } finally {
      await device.terminateApp();
    }
  });
});
