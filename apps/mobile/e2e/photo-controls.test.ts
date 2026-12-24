// Separate signed-out UI coverage, independent of held staging agreements.
// This never selects media or sends an upload, payment, or job transition.
import { expect } from 'detox';
import { freshInstall } from './fresh-install';

describe('Standalone photo controls on a fresh, signed-out device', () => {
  beforeAll(async () => {
    await freshInstall({ camera: 'YES', photos: 'YES' });
    await device.disableSynchronization();
    await waitFor(element(by.label('Sign in to an existing account')))
      .toBeVisible()
      .withTimeout(90000);
    await device.openURL({ url: 'mintenance://detox-photo-fixture' });
    await waitFor(element(by.id('photo-fixture')))
      .toBeVisible()
      .withTimeout(15000);
  });
  afterAll(async () => {
    await device.terminateApp();
  });

  it('offers the before-photo action and opens the upload screen', async () => {
    const button = element(by.id('before-photos-button'));
    await expect(button).toHaveLabel('Upload Before Photos');
    await button.tap();
    await waitFor(
      element(by.text('Document the current condition before starting work'))
    )
      .toBeVisible()
      .withTimeout(10000);
  });
  it('offers camera and gallery actions', async () => {
    await expect(element(by.label('Take a photo'))).toBeVisible();
    await expect(element(by.label('Choose from gallery'))).toBeVisible();
  });
  it('shows the minimum before photo count', async () => {
    await expect(
      element(by.text('0 photos selected (minimum 1 required)'))
    ).toExist();
  });
  it('explains the required views', async () => {
    await expect(
      element(by.text(/^Take clear photos of the area that needs work[.].*/))
    ).toExist();
  });
  it('explains how to add a photo and offers no empty upload', async () => {
    await expect(
      element(by.text('Take a photo or choose one from your gallery'))
    ).toBeVisible();
    await expect(element(by.label('Upload photos'))).not.toExist();
    await expect(element(by.text('Upload 0 Photos'))).not.toExist();
  });
  it('returns to the before-photo action', async () => {
    await element(by.label('Go back')).tap();
    await waitFor(element(by.id('before-photos-button')))
      .toBeVisible()
      .withTimeout(10000);
  });
  it('opens the separate after-photo controls with the current evidence requirements', async () => {
    await element(by.id('photo-fixture-after')).tap();
    const after = element(by.text('Upload after photos'));
    await waitFor(after).toBeVisible().withTimeout(10000);
    await after.tap();
    await waitFor(
      element(by.text('Document the completed work for homeowner review'))
    )
      .toBeVisible()
      .withTimeout(10000);
    await expect(
      element(
        by.text(
          /^Upload at least three accepted after photos per completion cycle.*/
        )
      )
    ).toExist();
    await expect(
      element(
        by.text('0 photos selected (3 accepted photos required per cycle)')
      )
    ).toExist();
    await expect(element(by.label('Take a photo'))).toBeVisible();
    await expect(element(by.label('Choose from gallery'))).toBeVisible();
    await expect(element(by.label('Upload photos'))).not.toExist();
    await element(by.label('Go back')).tap();
    await waitFor(after).toBeVisible().withTimeout(10000);
  });
  it('shows a local comparison and can cancel changes without approving or sending work', async () => {
    await element(by.id('photo-fixture-review')).tap();
    const request = element(by.label('Request changes to the work'));
    await waitFor(request).toBeVisible().withTimeout(10000);
    await expect(
      element(
        by.label(
          'Before and after photo comparison. Drag the slider to compare.'
        )
      )
    ).toBeVisible();
    await expect(
      element(
        by.text(
          'Drag the slider to compare before and after photos. Approve if satisfied, or request changes.'
        )
      )
    ).toBeVisible();
    await expect(element(by.label('Approve the completed work'))).toBeVisible();
    await request.tap();
    await waitFor(element(by.text('What changes are needed?')))
      .toBeVisible()
      .withTimeout(10000);
    await element(by.text('Cancel')).tap();
    await waitFor(request).toBeVisible().withTimeout(10000);
  });
});
