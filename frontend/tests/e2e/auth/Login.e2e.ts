import { expect, Page, test } from '@playwright/test';
import {
  BACKEND_URL,
  mockSettings,
  SettingsOverrides,
} from '../helpers/settings';
import { guardBackend } from '../helpers/backend';
import { mockAppRoutes } from '../helpers/routes';
import { mockUserWithTerms } from '../helpers/data';

/** Login page with mocked settings; any other backend call fails the test. */
async function openLogin(page: Page, settings: SettingsOverrides = {}) {
  // On the context, so that mocks added later (page or context) win.
  const backend = await guardBackend(page.context());
  await mockSettings(page.context(), settings);
  await page.goto('/auth/login');
  return backend;
}

const oidcButton = (page: Page) =>
  page.getByRole('button', {
    name: /login with openid provider|connexion avec le fournisseur openid/i,
  });

test.describe('Login Page', () => {
  test.describe('Page Structure', () => {
    test('should load login page successfully', async ({ page }) => {
      const backend = await openLogin(page);
      await expect(page.locator('h1, h2').first()).toBeVisible();
      await expect(page.locator('input[name="mail"]')).toBeVisible();
      backend.expectNone();
    });

    test('should have back navigation link', async ({ page }) => {
      await openLogin(page);
      await expect(page.locator('a[href="/"]').first()).toBeVisible();
    });

    test('should have sign up link', async ({ page }) => {
      await openLogin(page, { ALLOW_NEW_USER: 'true' });
      await expect(page.locator('a[href="/auth/signin"]')).toBeVisible();
    });
  });

  test.describe('Classic Authentication Form', () => {
    test('should display email and password fields', async ({ page }) => {
      await openLogin(page);
      await expect(page.locator('input[name="mail"]')).toBeVisible();
      await expect(page.locator('input[name="password"]')).toHaveAttribute(
        'type',
        'password',
      );
    });

    test('should have forgot password link', async ({ page }) => {
      await openLogin(page);
      await expect(
        page.locator('button').filter({
          hasText: /mot de passe|password|oublié|forgot/i,
        }),
      ).toBeVisible();
    });

    test('should refuse an invalid email without calling the backend', async ({
      page,
    }) => {
      const backend = await openLogin(page);
      let loginCalls = 0;
      await page.route(`${BACKEND_URL}/auth/login`, (route) => {
        loginCalls++;
        return route.fulfill({ status: 500 });
      });

      await page.locator('input[name="mail"]').fill('not-an-email');
      await page.locator('input[name="password"]').fill('whatever');
      await page.locator('button[type="submit"]').click();

      await expect(page.locator('input[name="mail"]')).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      expect(loginCalls).toBe(0);
      backend.expectNone();
    });

    test('should send the credentials and open the projects', async ({
      page,
    }) => {
      const backend = await openLogin(page);
      let sentBody: unknown;
      await page.route(`${BACKEND_URL}/auth/login`, (route) => {
        sentBody = route.request().postDataJSON();
        return route.fulfill({ status: 200, json: { access_token: 'jwt' } });
      });
      // What the app loads once logged in.
      await page.route(`${BACKEND_URL}/auth/profile`, (route) =>
        route.fulfill({ status: 200, json: mockUserWithTerms }),
      );
      await mockAppRoutes(page.context());

      await page.locator('input[name="mail"]').fill('test@example.com');
      await page.locator('input[name="password"]').fill('a long password 1');
      await page.locator('button[type="submit"]').click();

      await expect(page).toHaveURL(/\/app\/my-projects/);
      expect(sentBody).toEqual({
        mail: 'test@example.com',
        password: 'a long password 1',
      });
      // The pages after login call other routes: only the login call matters
      // here, so the calls made after it are not checked.
      expect(backend.unmocked.filter((u) => u.includes('/auth/login'))).toEqual(
        [],
      );
    });
  });

  test.describe('OpenID Connect', () => {
    test('should show OIDC login button when configured', async ({ page }) => {
      await openLogin(page, { OPENID_CONNECTION: 'true' });
      await expect(oidcButton(page)).toBeVisible();
    });

    test('should show divider between classic and OIDC login', async ({
      page,
    }) => {
      await openLogin(page, {
        OPENID_CONNECTION: 'true',
        CLASSIC_AUTHENTICATION: 'true',
      });
      await expect(oidcButton(page)).toBeVisible();
      await expect(page.locator('hr.MuiDivider-root')).toBeVisible();
    });

    test('should not show OIDC section when disabled', async ({ page }) => {
      await openLogin(page, {
        OPENID_CONNECTION: 'false',
        CLASSIC_AUTHENTICATION: 'true',
      });
      await expect(page.locator('input[name="mail"]')).toBeVisible();
      await expect(oidcButton(page)).toHaveCount(0);
      await expect(page.locator('hr.MuiDivider-root')).toHaveCount(0);
    });
  });

  test.describe('Settings Integration', () => {
    test('should hide the password form when classic login is off', async ({
      page,
    }) => {
      await openLogin(page, {
        CLASSIC_AUTHENTICATION: 'false',
        OPENID_CONNECTION: 'true',
      });
      await expect(oidcButton(page)).toBeVisible();
      await expect(page.locator('input[name="mail"]')).toHaveCount(0);
    });

    test('should show both auth methods when both enabled', async ({
      page,
    }) => {
      const backend = await openLogin(page, {
        CLASSIC_AUTHENTICATION: 'true',
        OPENID_CONNECTION: 'true',
      });
      await expect(page.locator('input[name="mail"]')).toBeEnabled();
      await expect(page.locator('input[name="password"]')).toBeEnabled();
      await expect(oidcButton(page)).toBeVisible();
      backend.expectNone();
    });
  });
});
