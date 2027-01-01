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

async function openProfileSubscription() {
  if (device.getPlatform() !== 'ios') {
    await openMenuItem('profile-scroll', 'Subscription');
    return;
  }

  // When the activity summary arrives, the menu can move while the iOS
  // scroll view is still settling. Locate the row within Profile and adjust
  // from its current screen position instead of swiping to the top first.
  const profile = by.id('profile-scroll');
  const list = element(profile);
  const row = element(by.text('Subscription').withAncestor(profile));
  await waitFor(list).toBeVisible().withTimeout(10000);
  await waitFor(row).toExist().withTimeout(10000);
  for (let move = 0; move < 8; move++) {
    const viewport = await list.getAttributes();
    const item = await row.getAttributes();
    if (!('frame' in viewport) || !('frame' in item))
      throw new Error('Expected one iOS profile and one subscription row');
    const middle = viewport.frame.y + viewport.frame.height / 2;
    const rowY = item.frame.y + item.frame.height / 2;
    if (item.visible) {
      try {
        await expect(row).toBeVisible();
        break;
      } catch {
        // The midpoint alone can show even when the label is partly clipped.
      }
    }
    const below = rowY >= middle;
    await list.swipe(
      below ? 'up' : 'down',
      'slow',
      0.28,
      0.5,
      below ? 0.75 : 0.25
    );
    await settleIosTransition();
  }
  await waitFor(row).toBeVisible().withTimeout(5000);
  await row.tap();
}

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

  it('shows the homeowner’s Agency benefits or trial terms without starting checkout', async () => {
    await navigateToTab('Profile');
    await settleIosTransition();
    await openProfileSubscription();
    await settleIosTransition();

    // Both headings require a successful subscription status response. A
    // loading indicator, the navigation title or an error cannot pass.
    const heading = element(
      by.text(/^(Available Plans|Your early-user benefits are active)$/)
    );
    await waitFor(heading).toBeVisible().withTimeout(30000);
    const state = await heading.getAttributes();
    if ('elements' in state) throw new Error('Ambiguous subscription state');

    if ((state.text || state.label) === 'Your early-user benefits are active') {
      await expect(
        element(
          by.text(
            'Your early-access grant includes Agency features without a monthly subscription charge.'
          )
        )
      ).toBeVisible();
      await expect(element(by.text('Available Plans'))).not.toExist();
      await expect(element(by.text('Review offer'))).not.toExist();
      console.info('Verified homeowner Agency grant without an offer');
    } else {
      await expect(element(by.text('Available Plans'))).toBeVisible();
      await expect(element(by.text('Manage 1 property'))).toBeVisible();
      // Scope the scroll to this catalogue. Profile can remain mounted
      // under the native stack. No plan, trial or payment button is tapped.
      const catalogue = by
        .type(
          device.getPlatform() === 'ios'
            ? 'UIScrollView'
            : 'android.widget.ScrollView'
        )
        .withDescendant(by.text('Available Plans'));
      await element(catalogue).scrollTo('bottom');
      await waitFor(
        element(
          by.text(
            'If this is your first paid plan and you qualify, pay £0 for 30 days. ' +
              'Add a payment method at checkout. Then we charge £49.99 per month automatically. ' +
              'Cancel in Subscription settings before the trial ends to avoid a charge.'
          )
        )
      )
        .toBeVisible()
        .withTimeout(10000);
      console.info('Verified homeowner Agency trial terms without checkout');
    }
    await backToProfile();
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
