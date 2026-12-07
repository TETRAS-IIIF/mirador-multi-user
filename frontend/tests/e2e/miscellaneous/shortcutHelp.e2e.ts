import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockSettings } from '../helpers/settings';

test('? opens the keyboard shortcut sheet', async ({ page, context }) => {
  const backend = await mockLogin(context, page, {
    withTermsValidated: true,
  });
  await mockAppRoutes(context);
  await mockSettings(context);

  await page.goto('/app/projects', { waitUntil: 'networkidle' });
  await expect(
    page.getByText('Mon Premier Projet', { exact: true }),
  ).toBeVisible();
  // First-time tips stay hidden in automated browsers.
  await expect(page.getByText(/^Tip:/)).toHaveCount(0);

  await page.keyboard.press('Shift+?');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole('heading', { name: /^Reviewing drafts/ }),
  ).toBeVisible();
  await expect(sheet.getByText('Accept the draft')).toBeVisible();
  await expect(
    sheet.getByRole('heading', { name: /^Annotation editor/ }),
  ).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  backend.expectNone();
});
