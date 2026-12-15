import { expect } from 'detox';
import { freshInstall } from './fresh-install';
import { dashboardHeading, expectAssignedJob, loginAsHomeowner, navigateToTab } from './helpers';

describe('Homeowner Job Flow', () => {
  beforeAll(async () => {
    await freshInstall();
    await loginAsHomeowner();
  });

  it('should display the home screen with key sections', async () => {
    await expect(element(dashboardHeading())).toBeVisible();
  });

  it('shows the assigned job on the Jobs tab', async () => {
    await navigateToTab('Jobs');
    await expectAssignedJob();
  });

  it('opens the conversation list', async () => {
    await navigateToTab('Messages');
    await waitFor(element(by.text(/^(Conversations|CONVERSATIONS)$/))).toBeVisible().withTimeout(10000);
  });

  it('shows the homeowner profile', async () => {
    await navigateToTab('Profile');
    await expect(element(by.text('Homeowner'))).toBeVisible();
  });

  it('offers the posting action instead of contractor-only tools', async () => {
    await navigateToTab('Home');
    await expect(element(by.label('Post a job'))).toBeVisible();
    await expect(element(by.label('Business tools tab'))).not.toExist();
    await expect(element(by.label('Find jobs'))).not.toExist();
  });

  it('opens the quick job form with location, time and category', async () => {
    await navigateToTab('Add');
    for (const segment of ['Where', 'When', 'What']) {
      await expect(element(by.text(segment))).toBeVisible();
    }
    await expect(element(by.label('Continue to job details'))).toBeVisible();
  });
});
