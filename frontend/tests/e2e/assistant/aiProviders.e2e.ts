import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';

/**
 * Settings, "AI providers" tab, and the model picker, with MMU and the
 * assistant mocked. Needs the frontend served with VITE_ASSISTANT_URL set.
 */
const ASSISTANT = (process.env.VITE_ASSISTANT_URL || '').replace(/\/+$/, '');

test.skip(!ASSISTANT, 'Needs a frontend served with VITE_ASSISTANT_URL');

test('a user saves their own Mistral key and gets its models', async ({
  page,
  context,
}) => {
  await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  let saved: string | null = null;
  await context.route(`${ASSISTANT}/**`, (route) => {
    const req = route.request();
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'Authorization, Content-Type',
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
    };
    if (req.method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers });
    const path = new URL(req.url()).pathname;
    const answer = (json: unknown) =>
      route.fulfill({ status: 200, headers, json });
    if (path === '/assistant/keys/mistral') {
      saved = req.method() === 'PUT' ? req.postDataJSON().key : null;
      return answer({});
    }
    if (path === '/assistant/keys')
      return answer({
        enabled: true,
        allowed: true,
        providers: [
          { id: 'anthropic', label: 'Anthropic', key: null },
          {
            id: 'mistral',
            label: 'Mistral',
            key: saved && {
              last4: saved.slice(-4),
              updatedAt: '2026-12-22T10:00:00Z',
            },
          },
        ],
      });
    if (path === '/assistant/models') {
      const claude = { provider: 'anthropic', providerLabel: 'Anthropic' };
      const mistral = {
        provider: 'mistral',
        providerLabel: 'Mistral',
        keySource: 'user',
        costTier: 1,
      };
      return answer({
        default: 'claude-opus-5-5',
        lastUsed: null,
        models: [
          { id: 'claude-opus-5-5', label: 'Opus 5.5', costTier: 3, ...claude },
          {
            id: 'claude-haiku-5-5',
            label: 'Haiku 5.5',
            costTier: 1,
            ...claude,
          },
          ...(saved
            ? [
                {
                  id: 'mistral-large-4-0',
                  label: 'Mistral Large 4',
                  ...mistral,
                },
                {
                  id: 'mistral-5-flash',
                  label: 'Mistral 5 Flash (preview)',
                  ...mistral,
                },
              ]
            : []),
        ],
      });
    }
    return route.fulfill({ status: 404, headers, json: {} });
  });

  await page.goto('/app/settings/plan');
  await page.getByRole('tab', { name: 'AI providers' }).click();
  await expect(page).toHaveURL(/\/app\/settings\/ai-providers$/);
  await page.getByLabel('Mistral API key').fill('a-secret-mistral-key-9876');
  await page
    .getByRole('region', { name: 'Mistral' })
    .getByRole('button', { name: 'Save' })
    .click();
  await expect(page.getByText(/Key ending in 9876/)).toBeVisible();
  expect(saved).toBe('a-secret-mistral-key-9876');
  await expect(page.locator('body')).not.toContainText('a-secret-mistral');
});
