import { expect, test } from '@playwright/test';
import { mockSettings } from '../helpers/settings';

test.describe.configure({ mode: 'serial' });

// The landing page only shows what the instance settings allow: they are
// mocked, so these tests don't depend on how the stack is configured.
test.describe('Landing Page', () => {
  test.beforeEach(async ({ page }) => {
    await mockSettings(page, {
      CLASSIC_AUTHENTICATION: 'true',
      OPENID_CONNECTION: 'false',
      ALLOW_NEW_USER: 'true',
    });
  });

  test.describe('Internationalization', () => {
    const testCases = [
      {
        lang: 'fr',
        translations: {
          welcome: /Bienvenue sur (.+)/i,
          createAccount: /Créer un compte/i,
          login: /Connexion/i,
        },
      },
      {
        lang: 'en',
        translations: {
          welcome: /Welcome to (.+)/i,
          createAccount: /Create account/i,
          login: /Login/i,
        },
      },
    ];

    for (const { lang, translations } of testCases) {
      test(`should display correct ${lang} translations`, async ({ page }) => {
        await page.addInitScript(
          `window.localStorage.setItem('i18nextLng', '${lang}')`,
        );
        await page.goto('/');

        await expect(page.locator('h1')).toContainText(translations.welcome);
        await expect(
          page.getByRole('button', { name: translations.createAccount }),
        ).toBeVisible();
        await expect(
          page.getByRole('button', { name: translations.login }),
        ).toBeVisible();
      });
    }

    test('should fall back to default language when unknown language is set', async ({
      page,
    }) => {
      await page.addInitScript(
        `window.localStorage.setItem('i18nextLng', 'es')`,
      );
      await page.goto('/');
      await expect(page.locator('h1')).toContainText(/Welcome|Bienvenue/);
    });
  });

  test.describe('Authentication Flow', () => {
    test('should show only login button when registration is disabled', async ({
      page,
    }) => {
      await mockSettings(page, {
        CLASSIC_AUTHENTICATION: 'true',
        OPENID_CONNECTION: 'false',
        ALLOW_NEW_USER: 'false',
      });

      await page.goto('/');

      // Wait for the page to render before checking what is missing.
      await expect(
        page.getByRole('button', { name: /login|connexion/i }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: /create account|créer un compte/i }),
      ).toHaveCount(0);
    });

    test('should redirect to OIDC when OpenID is enabled and classic auth disabled', async ({
      page,
    }) => {
      await mockSettings(page, {
        CLASSIC_AUTHENTICATION: 'false',
        OPENID_CONNECTION: 'true',
        ALLOW_NEW_USER: 'true',
      });
      // Don't reach the real identity provider.
      await page.route('**/protocol/openid-connect/auth**', (route) =>
        route.fulfill({ status: 200, contentType: 'text/html', body: 'OIDC' }),
      );

      await page.goto('/');
      await expect(
        page.getByRole('button', { name: /create account|créer un compte/i }),
      ).toHaveCount(0);

      await Promise.all([
        page.waitForURL('**/protocol/openid-connect/auth**'),
        page
          .getByRole('button', {
            name: /login or register|se connecter ou créer un compte/i,
          })
          .click(),
      ]);

      const currentUrl = page.url();
      expect(currentUrl).toMatch(/\/protocol\/openid-connect\/auth/);
      expect(currentUrl).toContain('client_id=');
      expect(currentUrl).toContain('redirect_uri=');
      expect(currentUrl).toContain('response_type=code');
    });

    test('should navigate to signin page when classic auth is enabled', async ({
      page,
    }) => {
      await page.goto('/');

      const [navigation] = await Promise.all([
        page.waitForEvent('framenavigated'),
        page
          .getByRole('button', { name: /create account|créer un compte/i })
          .click(),
      ]);

      expect(navigation.url()).toContain('/auth/signin');
    });
  });

  test.describe('Responsiveness', () => {
    const viewports = [
      { width: 375, height: 667 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
    ];

    for (const viewport of viewports) {
      test(`should display correctly on ${viewport.width}px viewport`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto('/');
        await expect(page.locator('h1')).toBeVisible();
        await expect(
          page.getByRole('button', { name: /login|connexion/i }),
        ).toBeVisible();

        await expect(page.locator('body')).not.toHaveCSS(
          'overflow-x',
          'scroll',
        );
      });
    }
  });
});
