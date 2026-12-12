import { expect, test } from '@playwright/test';
import { establishSessionInContext, TEST_USERS } from './helpers/auth';

test('public help remains available to visitors', async ({ page }) => {
  await page.goto('/help');
  await expect(
    page.getByRole('heading', { name: 'How can we help?', exact: true })
  ).toBeVisible();
  await expect(page).toHaveURL(/\/help$/);
});

for (const role of ['homeowner', 'contractor'] as const) {
  for (const viewport of [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'narrow', width: 375, height: 812 },
  ]) {
    test(`${role} can use account Help on a ${viewport.name} screen`, async ({
      page,
    }) => {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      });
      expect(await establishSessionInContext(page, TEST_USERS[role])).toBe(
        true
      );

      await page.goto('/help');
      await expect(page).toHaveURL(/\/account\/help$/);
      await expect(
        page.getByRole('heading', { name: 'Account help' })
      ).toBeVisible();
      await expect(
        page.getByRole('region', { name: 'Support cases' })
      ).toBeVisible();
      await page
        .getByText('Browse frequently asked questions', { exact: true })
        .click();
      await page
        .getByLabel('Search frequently asked questions')
        .fill('zz-no-help-result');
      await expect(
        page.getByText('No results found', { exact: true })
      ).toBeVisible();
      await page.reload();
      await expect(
        page.getByRole('heading', { name: 'Account help' })
      ).toBeVisible();
      const workspace =
        role === 'contractor' ? '/contractor/dashboard-enhanced' : '/dashboard';
      await expect(
        page.getByRole('link', { name: 'Back to dashboard' })
      ).toHaveAttribute('href', workspace);
    });
  }
}

test('staff Help opens the admin inbox', async ({ page }) => {
  expect(await establishSessionInContext(page, TEST_USERS.admin)).toBe(true);
  await page.goto('/help');
  await expect(page).toHaveURL(/\/admin\/support$/);
  await expect(page).toHaveTitle(/Support inbox \| Mintenance admin/);
});
