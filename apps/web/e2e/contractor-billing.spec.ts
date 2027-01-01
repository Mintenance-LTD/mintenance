import { expect, test } from '@playwright/test';
import { establishSessionInContext, TEST_USERS } from './helpers/auth';

test('a cross-site checkout return keeps the Strict web session', async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error('A local test URL is required');
  const origin = new URL(baseURL);
  expect(['localhost', '127.0.0.1']).toContain(origin.hostname);
  expect(await establishSessionInContext(page, TEST_USERS.contractor)).toBe(
    true
  );
  // The E2E login also issues Supabase cookies. Exercise the app's normal
  // Strict cookie alone, as used by the password login page.
  await page.context().clearCookies({ name: /^sb-/ });
  const landing = new URL(
    '/subscription/trial-return?session_id=cs_test_browser',
    origin
  );
  const checkout = 'https://checkout.example.invalid/';
  await page.route(checkout, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<a href="' + landing.href + '">Return to Mintenance</a>',
    })
  );
  // No Stripe requests. The session endpoint, CSRF and browser navigation
  // are real, only the provider-backed status response is simulated.
  await page.route('**/api/subscriptions/trial/status', (route) => {
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({
      sessionId: 'cs_test_browser',
    });
    expect(route.request().headers()).toHaveProperty('x-csrf-token');
    return route.fulfill({
      json: {
        active: true,
        status: 'complete',
        trialEnd: Math.floor(Date.now() / 1000) + 3600,
      },
    });
  });
  await page.goto(checkout);
  await expect(page).toHaveURL(checkout);
  const navigation = page.waitForResponse(landing.href);
  await page.getByRole('link', { name: 'Return to Mintenance' }).click();
  const returned = await navigation;
  expect(returned.status()).toBe(200);
  expect(await returned.headerValue('referrer-policy')).toBe('no-referrer');
  await expect(
    page.getByRole('heading', { name: 'Your trial is active' })
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Manage subscription' })
  ).toHaveAttribute('href', '/contractor/subscription');
});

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
