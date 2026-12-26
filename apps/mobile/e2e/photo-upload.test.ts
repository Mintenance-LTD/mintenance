// These checks always use real staging accounts and a held, assigned job.
// Independent signed-out controls are exercised in photo-controls.test.ts.
import { expect } from 'detox';
import { freshInstall } from './fresh-install';
import {
  dashboardHeading,
  expectAssignedJob,
  loginAsContractor,
  loginAsHomeowner,
  navigateToTab,
  paymentHoldControl,
} from './helpers';

describe('Signed-in photo job on payment review', () => {
  it('shows the payment hold and prevents the contractor from uploading or starting', async () => {
    await freshInstall({ camera: 'YES', photos: 'YES' });
    await loginAsContractor('photos');
    await navigateToTab('Jobs');
    const job = await expectAssignedJob('photos');
    await job.tap();
    const held = paymentHoldControl();
    await waitFor(held).toBeVisible().withTimeout(15000);
    await expect(element(by.id('before-photos-button'))).not.toExist();
    await expect(element(by.label('Upload Before Photos'))).not.toExist();
    await expect(element(by.label('Start Job'))).not.toExist();
    await expect(element(by.id('photo-fixture'))).not.toExist();
  });

  it('opens the homeowner’s assigned job without offering approval or a repeat payment', async () => {
    await freshInstall();
    await loginAsHomeowner('photos');
    await navigateToTab('Jobs');
    const job = await expectAssignedJob('photos');
    await job.tap();
    // This assigned fixture has no scheduled visit. Wait for the accepted
    // contract section so an empty/loading view cannot pass a negative check.
    await waitFor(element(by.text('View schedule and work dates')))
      .toBeVisible()
      .withTimeout(15000);
    await expect(element(by.label('Review Work'))).not.toExist();
    await expect(element(by.label('Approve the completed work'))).not.toExist();
    await expect(element(by.label('Pay Now'))).not.toExist();
    await expect(element(by.id('photo-fixture'))).not.toExist();
  });
});

describe('Camera Permission Handling', () => {
  it('shows the assigned job with camera and photos denied', async () => {
    await freshInstall({ camera: 'NO', photos: 'NO' });
    await loginAsContractor('photos');
    await navigateToTab('Jobs');

    // This checks read access without triggering capture or uploading.
    await expectAssignedJob('photos');
  });

  it('opens the dashboard with camera and photos granted', async () => {
    await freshInstall({ camera: 'YES', photos: 'YES' });
    await loginAsContractor('photos');

    // The app should render without permission errors
    await expect(element(dashboardHeading())).toBeVisible();
  });
});
