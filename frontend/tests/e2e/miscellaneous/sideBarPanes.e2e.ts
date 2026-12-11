import { expect, test, type Page } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockProjects } from '../helpers/data';

/**
 * The right side bar stacks every panel at once, each resizable, and the
 * open project's viewer goes up to it.
 */
const ASSISTANT = (process.env.VITE_ASSISTANT_URL || '').replace(/\/+$/, '');
const PANELS = [...(ASSISTANT ? ['assistant'] : []), 'media', 'manifests'];

const boxOf = async (page: Page, testId: string) =>
  (await page.getByTestId(testId).boundingBox())!;

test('every panel is stacked in the side bar, next to the viewer', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(
    (slots) =>
      localStorage.setItem(
        'mmu.sideBar.layout',
        JSON.stringify({ open: true, slots }),
      ),
    PANELS,
  );
  await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  const json = (body: unknown) => ({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });
  // A project never opened yet: Mirador starts with its default workspace.
  await context.route('**/link-group-project/user/projects/*', (route) =>
    route.fulfill(
      json([{ ...mockProjects[0], rights: 'admin', userWorkspace: null }]),
    ),
  );
  if (ASSISTANT)
    await context.route(`${ASSISTANT}/assistant/**`, (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/conversations/current'))
        return route.fulfill(
          json({ conversationId: null, title: null, messages: [] }),
        );
      if (path.endsWith('/models'))
        return route.fulfill(
          json({
            default: 'm',
            models: [{ id: 'm', label: 'Model', costTier: 1 }],
          }),
        );
      if (path.endsWith('/runs') || path.endsWith('/conversations'))
        return route.fulfill(json([]));
      return route.fulfill({ status: 404, body: '' });
    });

  await page.goto('/app/projects/1');
  await expect(page.getByText('Your resource list is empty')).toBeVisible();

  // All shown, one under the other, the same height.
  const boxes = [];
  for (const id of PANELS) boxes.push(await boxOf(page, `side-panel-${id}`));
  boxes.slice(1).forEach((box, index) => {
    expect(box.y).toBeGreaterThanOrEqual(boxes[index].y + boxes[index].height);
    expect(Math.abs(box.height - boxes[index].height)).toBeLessThan(2);
  });

  // The viewer ends close to the bar.
  const viewer = (await page.locator('.mirador-viewer').boundingBox())!;
  const bar = await boxOf(page, 'side-bar');
  const gap = bar.x - (viewer.x + viewer.width);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(8);

  // The last divider, dragged up: the last panel grows by as much, from the
  // one above it only.
  const divider = (await page
    .getByTestId('side-bar-divider')
    .last()
    .boundingBox())!;
  const x = divider.x + divider.width / 2;
  const y = divider.y + divider.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 80, { steps: 4 });
  await page.mouse.up();
  const last = await boxOf(page, 'side-panel-manifests');
  expect(Math.abs(last.height - (boxes.at(-1)!.height + 80))).toBeLessThan(3);
  if (ASSISTANT) {
    const first = await boxOf(page, 'side-panel-assistant');
    expect(Math.abs(first.height - boxes[0].height)).toBeLessThan(2);
  }
});
