import { expect, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';

/**
 * The assistant panel in a window of its own: the conversation is asked
 * and answered there, and it comes back to the side bar as it was.
 * MMU and the assistant are mocked. Needs a frontend served with
 * VITE_ASSISTANT_URL (the assistant panel exists only then).
 */
const BACKEND = process.env.VITE_BACKEND_URL || 'http://localhost:3000';
const ASSISTANT = (process.env.VITE_ASSISTANT_URL || '').replace(/\/+$/, '');

test.skip(!ASSISTANT, 'Needs a frontend served with VITE_ASSISTANT_URL');

const sse = (events: unknown[]) =>
  events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('');

test('the assistant moves to a window of its own and answers there', async ({
  page,
  context,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'mmu.sideBar.layout',
      JSON.stringify({ open: true, slots: ['assistant', null] }),
    ),
  );
  await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  for (const path of [
    'link-media-group/medias',
    'link-manifest-group/manifests',
  ])
    await context.route(`${BACKEND}/${path}`, (route) =>
      route.fulfill(json([])),
    );
  const asked: string[] = [];
  await context.route(`${ASSISTANT}/assistant/**`, (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/assistant/, '');
    if (path === '/chat') {
      asked.push(route.request().postDataJSON().message);
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sse([
          { type: 'run', runId: 'r1', conversationId: 1, model: 'm' },
          { type: 'text', delta: 'Hello from ' },
          { type: 'text', delta: 'the other window' },
        ]),
      });
    }
    if (path === '/conversations/current')
      return route.fulfill(
        json({ conversationId: null, title: null, messages: [] }),
      );
    if (path === '/models')
      return route.fulfill(
        json({
          default: 'm',
          models: [{ id: 'm', label: 'Model', costTier: 1 }],
        }),
      );
    if (path === '/runs' || path === '/conversations')
      return route.fulfill(json([]));
    return route.fulfill({ status: 404, body: '' });
  });

  await page.goto('/app/my-projects', { waitUntil: 'networkidle' });
  const header = page.getByTestId('side-panel-header-assistant');
  await expect(header).toBeVisible();

  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    header
      .getByRole('button', { name: 'Move Assistant to a new window' })
      .click(),
  ]);
  await expect(popup).toHaveTitle('Assistant');
  await expect(page.getByTestId('side-panel-header-assistant')).toBeHidden();

  // Asked and answered in the window.
  const composer = popup.getByRole('textbox').last();
  await composer.fill('Describe this folio');
  await composer.press('Enter');
  await expect(popup.getByText('Hello from the other window')).toBeVisible();
  expect(asked).toEqual(['Describe this folio']);

  // Ctrl + / in the app brings the window forward, the panel stays there.
  await page.keyboard.press('Control+/');
  await expect(page.getByTestId('side-panel-header-assistant')).toBeHidden();

  // Back in the side bar: the same conversation.
  await Promise.all([
    popup.waitForEvent('close'),
    popup
      .getByRole('button', { name: 'Move Assistant back to the side bar' })
      .click()
      .catch(() => undefined),
  ]);
  await expect(page.getByText('Hello from the other window')).toBeVisible();
  await expect(page.getByText('Describe this folio')).toBeVisible();
});
