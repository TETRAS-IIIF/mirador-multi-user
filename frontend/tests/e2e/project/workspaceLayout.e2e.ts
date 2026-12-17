import { BrowserContext, expect, Page, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockSettings } from '../helpers/settings';
import { mockProjects, mockUser } from '../helpers/data';

const BACKEND = process.env.VITE_BACKEND_URL || 'http://localhost:3000';
const json = (body: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

/** Where Mirador sits, and whether the page column scrolls. */
const measure = (page: Page) =>
  page.evaluate(() => {
    // The element Mirador is mounted in.
    const viewer = document
      .querySelector('.mirador-viewer')
      ?.closest('[id^="mirador-"]');
    const column = document.getElementById('mmu-page-column');
    const scroller = column?.lastElementChild as HTMLElement | undefined;
    if (!viewer || !scroller) return null;
    const box = viewer.getBoundingClientRect();
    return {
      top: Math.round(box.top),
      bottom: Math.round(box.bottom),
      windowHeight: window.innerHeight,
      overflow: scroller.scrollHeight - scroller.clientHeight,
    };
  });

const openWorkspace = async (
  page: Page,
  context: BrowserContext,
  showTips: boolean,
) => {
  if (showTips) {
    // Tips stay hidden in automated browsers: show them here.
    await page.addInitScript(() =>
      Object.defineProperty(navigator, 'webdriver', { get: () => false }),
    );
  }
  await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context);
  // No saved workspace: Mirador starts from its default state.
  await context.route(
    `${BACKEND}/link-group-project/user/projects/${mockUser.id}`,
    (route) =>
      route.fulfill(json([{ ...mockProjects[0], userWorkspace: null }])),
  );
  await context.route(/link-group-project\/project\/(isLocked|lock)/, (route) =>
    route.fulfill(json(false)),
  );
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/app/projects/1', { waitUntil: 'networkidle' });
  await expect(page.locator('.mirador-viewer')).toBeVisible();
};

test('the search sits in the side menu and the workspace fills the window', async ({
  page,
  context,
}) => {
  await openWorkspace(page, context, false);

  const search = page.getByTestId('top-bar-search');
  await expect(
    page.locator('.MuiDrawer-paper').getByTestId('top-bar-search'),
  ).toBeVisible();
  await expect(page.locator('#mmu-page-column > header')).toHaveCount(0);

  const layout = await measure(page);
  expect(layout).not.toBeNull();
  // Only the workspace's padding (16px) around Mirador, nothing scrolls.
  expect(layout!.top).toBe(16);
  expect(layout!.bottom).toBe(layout!.windowHeight - 16);
  expect(layout!.overflow).toBe(0);

  // Collapsed, the side menu keeps the search as an icon.
  // By name: MUI leaves the icons' test ids out of production builds, which
  // the CI stack serves.
  await page.getByRole('button', { name: 'Collapse the menu' }).click();
  await expect(search).toBeVisible();
  await search.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('the shortcut tip floats over the workspace without shrinking it', async ({
  page,
  context,
}) => {
  await openWorkspace(page, context, true);

  await expect(page.getByTestId('shortcut-hint-workspace')).toBeVisible();
  const layout = await measure(page);
  expect(layout).not.toBeNull();
  expect(layout!.top).toBe(16);
  expect(layout!.bottom).toBe(layout!.windowHeight - 16);
  expect(layout!.overflow).toBe(0);
});
