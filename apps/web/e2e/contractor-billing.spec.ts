import { expect, test } from '@playwright/test';
import { establishSessionInContext, TEST_USERS } from './helpers/auth';

test('contractor can reach payouts and recover from a billing error', async ({
  page,
}) => {
  expect(await establishSessionInContext(page, TEST_USERS.contractor)).toBe(
    true
  );
  const reject = page.getByRole('button', {
    name: 'Reject Non-Essential',
    exact: true,
  });
  await page.addLocatorHandler(reject, () => reject.click());
  let available = false;
  await page.route('**/api/payments/methods', (route) =>
    route.fulfill(
      available
        ? { json: { paymentMethods: [] } }
        : { status: 503, json: { error: 'Unavailable' } }
    )
  );
  await page.goto('/contractor/subscription/payment-methods');
  await expect(page).toHaveURL(/\/contractor\/settings\?section=payments$/);
  await expect(
    page.getByRole('link', { name: 'Manage payouts with Stripe' })
  ).toHaveAttribute('href', '/contractor/payouts/onboarding');
  const retry = page.getByRole('button', { name: 'Try again', exact: true });
  await expect(retry).toBeVisible();
  await expect(page.getByText('No payment methods added yet')).toBeHidden();
  available = true;
  await retry.click();
  await expect(page.getByText('No payment methods added yet')).toBeVisible();
  await expect(retry).toBeHidden();
});
