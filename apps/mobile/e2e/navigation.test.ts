import { expect } from 'detox';
import {
  backToProfile,
  expectAssignedJob,
  loginAsHomeowner,
  loginAsContractor,
  navigateToTab,
  openMenuItem,
  openPaymentHistory,
} from './helpers';

describe('Tab Navigation', () => {
  beforeAll(async () => {
    await device.launchApp({ newInstance: true, delete: true });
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
    for (const tab of ['Jobs', 'Home', 'Messages', 'Profile', 'Jobs', 'Home']) {
      await element(by.label(tab + ' tab')).tap();
    }
    await waitFor(element(by.id('home-screen')))
      .toBeVisible()
      .withTimeout(10000);
  });

  it('opens the quick job modal', async () => {
    await navigateToTab('Add');
    await expect(element(by.label('Search and create job'))).toBeVisible();
  });
});

describe('Profile Sub-Screen Navigation', () => {
  beforeAll(async () => {
    await device.launchApp({ newInstance: true, delete: true });
    await loginAsHomeowner();
  });

  it('opens the profile', async () => {
    await navigateToTab('Profile');
  });

  it('navigates to payment history through Settings and back', async () => {
    await openPaymentHistory();
    await element(by.id('payment-history-back')).tap();
    await waitFor(element(by.id('settings-scroll')))
      .toBeVisible()
      .withTimeout(10000);
    await backToProfile();
  });

  it('navigates to escrow and back', async () => {
    await openMenuItem('profile-scroll', 'Escrow Dashboard');
    await waitFor(
      element(by.text('Money you have set aside for your contractors.'))
    )
      .toBeVisible()
      .withTimeout(15000);
    await backToProfile();
  });

  it('returns to Home from a nested screen', async () => {
    await openPaymentHistory();
    await element(by.id('payment-history-back')).tap();
    await waitFor(element(by.id('settings-scroll')))
      .toBeVisible()
      .withTimeout(10000);
    await backToProfile();
    await navigateToTab('Home');
  });
});

describe('Contractor Tab Navigation', () => {
  beforeAll(async () => {
    await device.launchApp({ newInstance: true, delete: true });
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

  it('shows the assigned job and opens the work map', async () => {
    await navigateToTab('Jobs');
    await expectAssignedJob();
    await navigateToTab('Find');
    await expect(element(by.text('Find work on the map'))).toBeVisible();
  });

  it('opens Documents from Business and returns', async () => {
    await navigateToTab('Business');
    await openMenuItem('business-scroll', 'Documents: Files & certs');
    await waitFor(element(by.text('Documents')))
      .toBeVisible()
      .withTimeout(10000);
    await element(by.label('Go back')).tap();
    await waitFor(element(by.id('business-scroll')))
      .toBeVisible()
      .withTimeout(10000);
  });

  it('returns to Home from the contractor profile', async () => {
    await navigateToTab('Profile');
    await navigateToTab('Home');
  });
});
