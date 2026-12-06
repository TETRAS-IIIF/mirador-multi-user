import { expect, test } from '@playwright/test';
import { getSetting } from '../helpers/settings';

test.describe('App is up', () => {
  test('should load the application shell', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle('MMU');
    await expect(page.locator('#root')).toBeVisible();
  });

  // Smoke test of the real stack: what the login page offers depends on the
  // instance settings, read from the backend.
  test('should show login UI', async ({ page, request }) => {
    const classic =
      (await getSetting(request, 'CLASSIC_AUTHENTICATION')) === 'true';
    const openId = (await getSetting(request, 'OPENID_CONNECTION')) === 'true';
    test.skip(
      !classic && !openId,
      'Neither classic nor OpenID login is enabled on this instance',
    );

    await page.goto('/auth/login');
    await page.waitForLoadState('networkidle');

    if (classic) {
      await expect(page.locator('input[name="mail"]')).toBeVisible();
      await expect(page.locator('input[name="password"]')).toBeVisible();
      await expect(page.locator('button[type="submit"]')).toBeVisible();
    } else {
      await expect(page.locator('input[name="mail"]')).toHaveCount(0);
    }

    const openIdButton = page.getByRole('button', { name: /openid/i });
    if (openId) {
      await expect(openIdButton).toBeVisible();
    } else {
      await expect(openIdButton).toHaveCount(0);
    }
  });
});
