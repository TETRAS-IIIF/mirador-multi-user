import { expect, Locator, test } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockProjects, mockUser } from '../helpers/data';
import { BACKEND_URL } from '../helpers/settings';

/**
 * Project edit dialog on a phone: full screen, and its tabs scroll so the
 * last one stays reachable.
 */

test.use({ viewport: { width: 360, height: 740 } });

test('on a phone the project dialog fills the screen and every tab is reachable', async ({
  page,
  context,
}) => {
  await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await context.route(
    `${BACKEND_URL}/link-group-project/user/projects/${mockUser.id}`,
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(mockProjects),
      }),
  );
  await page.goto('/app/projects', { waitUntil: 'networkidle' });

  await page.getByRole('button', { name: 'Configuration' }).first().click();
  const tabs = page.getByTestId('edit-tabs');
  await expect(tabs.getByRole('tablist')).toBeVisible();

  // Full screen: the dialog box spans the whole viewport width.
  const box = await page.locator('[data-fullscreen="true"]').boundingBox();
  expect(box?.x).toBe(0);
  expect(box?.width).toBe(360);

  // The tabs don't fit: the forward scroll button brings the last one in.
  const last = tabs.getByRole('tab').last();
  expect(await isInView(last)).toBe(false);
  // MUI's scroll buttons have no accessible name: found by their class.
  const forward = tabs.locator('.MuiTabs-scrollButtons').last();
  await expect(async () => {
    if (!(await isInView(last))) await forward.click();
    expect(await isInView(last)).toBe(true);
  }).toPass();
  await last.click();
  await expect(last).toHaveAttribute('aria-selected', 'true');

  // Nothing in the page scrolls sideways.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

const isInView = async (locator: Locator): Promise<boolean> => {
  const box = await locator.boundingBox();
  return !!box && box.x >= 0 && box.x + box.width <= 360;
};
