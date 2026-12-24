import { expect, test, type Page } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });
test.setTimeout(150000);
async function visit(page: Page, path: string) {
  const response = await page.goto(path, { waitUntil: 'domcontentloaded' });
  expect(response?.ok()).toBe(true);
  await expect(page.locator('main h1')).toHaveCount(1);
  const consent = page.getByRole('button', {
    name: 'Reject Non-Essential',
    exact: true,
  });
  await consent.click({ timeout: 45000 });
  await expect(page.locator('body')).toBeVisible();
}
test('homepage controls, role links and mobile navigation', async ({
  page,
}) => {
  await visit(page, '/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Property care'
  );
  for (const [role, slug] of [
    ['Homeowners', 'homeowners'],
    ['Letting agents', 'letting-agents'],
    ['Contractors', 'contractors'],
  ]) {
    await expect(
      page
        .getByRole('main')
        .getByRole('link', { name: new RegExp('^' + role) })
        .first()
    ).toHaveAttribute('href', '/for-' + slug);
  }
  await page.getByRole('button', { name: 'Next slide' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Every property'
  );
  await page.getByRole('button', { name: 'Previous slide' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'Property care'
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('button', { name: 'Open menu' }).click();
  await nav.getByRole('button', { name: 'Who it’s for' }).click();
  await expect(nav.getByRole('link', { name: 'Contractors' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(nav.getByRole('button', { name: 'Who it’s for' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(nav.getByRole('button', { name: 'Open menu' })).toBeFocused();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth)
  ).toBeLessThanOrEqual(390);
});
test('contractor slide opens the relevant tour on the homepage', async ({
  page,
}) => {
  await visit(page, '/');
  await page.getByRole('button', { name: 'Previous slide' }).click();
  await page
    .getByRole('link', { name: 'Watch demo', exact: true })
    .first()
    .click();
  await expect(page.locator('#demo-local-work video')).toBeInViewport();
  await expect(page.locator('video track')).toHaveAttribute(
    'src',
    /local-work.vtt$/
  );
});
test('contractor can explore web and phone previews and a captioned tour', async ({
  page,
}) => {
  await visit(page, '/for-contractors');
  await page.getByRole('button', { name: 'Quote and invoice' }).click();
  await page.getByRole('button', { name: 'View mobile' }).click();
  await page.getByRole('button', { name: /Enlarge/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: /Your trade. Your business/ }).click();
  await expect(page.locator('video track')).toHaveAttribute(
    'src',
    /business.vtt$/
  );
  await expect(
    page.getByRole('link', { name: 'Join as a contractor' }).first()
  ).toHaveAttribute('href', '/register?role=contractor');
});
test('agency demo carries the enquiry type into contact', async ({ page }) => {
  await visit(page, '/for-letting-agents');
  await page.getByRole('link', { name: 'Book a demo' }).first().click();
  await expect(page.locator('#contact-category')).toHaveValue('agency-demo', {
    timeout: 60000,
  });
  await expect(page.locator('#contact-property-count')).toBeVisible();
});
test('contractor Basic goes to registration without starting checkout', async ({
  page,
}) => {
  const payments: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/api/subscriptions/create'))
      payments.push(req.method());
  });
  await visit(page, '/pricing?audience=contractor#plans');
  await expect(
    page.getByRole('button', { name: 'Contractor', exact: true })
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('switch', { name: 'Annual billing' }).click();
  await expect(
    page.getByRole('switch', { name: 'Annual billing' })
  ).toBeChecked();
  await page.getByRole('button', { name: 'Start Free', exact: true }).click();
  await expect(page).toHaveURL(/register\?role=contractor/, { timeout: 60000 });
  expect(payments).toEqual([]);
});

test('FAQ and newsletter give feedback without leaving the page', async ({
  page,
}) => {
  let attempts = 0;
  await page.route('**/api/newsletter', async (route) => {
    attempts++;
    await route.fulfill(
      attempts === 1
        ? { status: 503, json: { error: 'Please try again later.' } }
        : {
            status: 200,
            json: {
              message: 'Request received. Existing opt-outs will be respected.',
            },
          }
    );
  });
  await visit(page, '/');
  const question = page
    .locator('summary')
    .filter({ hasText: 'How much does Mintenance cost?' });
  await question.click();
  await expect(page.locator('details[open]')).toContainText(
    'Posting a job is free'
  );
  const footer = page
    .locator('footer')
    .filter({ has: page.locator('#newsletter-email') });
  const input = footer.getByLabel('Get occasional updates');
  await input.fill('qa@example.invalid');
  const subscribe = footer.getByRole('button', {
    name: 'Subscribe to newsletter',
  });
  await subscribe.click();
  await expect(footer.getByRole('alert')).toContainText(
    'Please try again later.'
  );
  await subscribe.click();
  const status = footer.getByRole('status');
  await expect(status).toContainText('Request received.');
  await expect(status).toContainText('If you previously opted out');
  await expect(status).toContainText('support@mintenance.co.uk');
  await expect(status).not.toContainText('You’re on the list');
  await expect(input).toHaveValue('');
  expect(attempts).toBe(2);
});

test('help search fits small screens and carries the query into FAQs', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await visit(page, '/help');
  const search = page.getByRole('button', { name: 'Search', exact: true });
  await expect(search).toBeInViewport({ ratio: 1 });
  await page.getByLabel('Search help').fill('payments');
  await search.click();
  await expect(
    page.getByLabel('Search frequently asked questions')
  ).toHaveValue('payments', { timeout: 60000 });
});

test('photo selection stays local until consent and interrupted submissions remain retryable', async ({
  page,
}) => {
  const uploads: { consent?: boolean; imageUrls?: string[] }[] = [];
  // Keep both synthetic calls isolated from the IP budget of other browser workers.
  const csrfHeaders: string[] = [];
  await page.route('**/api/csrf', (route) =>
    route.fulfill({ json: { token: 'fixture-photo-token' } })
  );
  await page.route('**/api/building-surveyor/demo', async (route) => {
    csrfHeaders.push(route.request().headers()['x-csrf-token']);
    uploads.push(route.request().postDataJSON());
    await route.fulfill(
      uploads.length === 1
        ? { status: 503, json: {} }
        : {
            json: {
              decision: 'escalate',
              diagnosisStatus: 'not_established',
              action: 'review',
              signs: [],
            },
          }
    );
  });
  await visit(page, '/try-mint-ai');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    canvas.getContext('2d')!.fillRect(0, 0, 64, 64);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const photo = {
    name: 'test.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  };
  const picker = page.getByLabel('Choose property damage photos');
  await picker.setInputFiles(photo);
  await expect(page.getByText(/OpenAI/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Remove image 1' }).click();
  await expect(
    page.getByRole('button', { name: 'Send for analysis' })
  ).toHaveCount(0);
  await picker.setInputFiles(photo);
  const send = page.getByRole('button', { name: 'Send for analysis' });
  await expect(send).toBeVisible();
  expect(uploads).toHaveLength(0);
  await send.click();
  await expect(page.getByText(/Photo check unavailable/)).toBeVisible();
  await page
    .getByRole('button', { name: 'Retry sending for analysis' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Arrange a professional inspection.' })
  ).toBeVisible();
  expect(uploads).toHaveLength(2);
  expect(csrfHeaders).toEqual(['fixture-photo-token', 'fixture-photo-token']);
  for (const upload of uploads) {
    expect(upload.consent).toBe(true);
    expect(upload.imageUrls).toHaveLength(1);
    expect(upload.imageUrls?.[0]).toMatch(/^data:image\/jpeg;base64,/);
  }
});
