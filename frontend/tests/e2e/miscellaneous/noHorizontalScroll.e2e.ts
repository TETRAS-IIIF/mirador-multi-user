import { expect, test, type Page } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockUser } from '../helpers/data';

/**
 * The open right side bar (assistant and Library) takes about 440px of the
 * window. The main pages must shrink with it (long titles get an ellipsis)
 * instead of scrolling sideways.
 */
const BACKEND = process.env.VITE_BACKEND_URL || 'http://localhost:3000';
const date = new Date('2024-01-01T00:00:00Z').toISOString();
const long =
  'A rather long title that would make the row wider than the page if it could not shrink';
const common = {
  title: long,
  description: long,
  hash: 'hash',
  idCreator: mockUser.id,
  origin: 'link',
  metadata: {},
  rights: 'admin',
  created_at: date,
  updated_at: date,
};
const manifest = {
  ...common,
  id: 7,
  path: 'manifest.json',
  url: 'https://example.org/manifest.json',
};
const media = {
  ...common,
  id: 8,
  url: 'https://example.org/image.png',
  mediaTypes: 'image',
};
const group = {
  id: 9,
  title: long,
  description: long,
  type: 'multi-user',
  rights: 'admin',
  ownerId: mockUser.id,
  users: [],
};

/** Elements that scroll sideways because their content is too wide. */
function horizontalScrollers(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('*'))
      .filter((el) => {
        const overflowX = getComputedStyle(el).overflowX;
        return (
          (overflowX === 'auto' || overflowX === 'scroll') &&
          el.scrollWidth > el.clientWidth + 1 &&
          // A wide table may scroll inside its own box.
          !el.classList.contains('MuiTableContainer-root')
        );
      })
      .map((el) => `${el.tagName} ${el.scrollWidth}>${el.clientWidth}`)
      .concat(
        document.documentElement.scrollWidth > window.innerWidth
          ? ['document']
          : [],
      ),
  );
}

for (const width of [1280, 1024]) {
  test(`main pages do not scroll sideways with the side bar open (${width}px)`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    // Media and Manifests stacked: both slots in use.
    await page.addInitScript(() =>
      localStorage.setItem(
        'mmu.sideBar.layout',
        JSON.stringify({ open: true, slots: ['media', 'manifests'] }),
      ),
    );
    await mockLogin(context, page, { withTermsValidated: true });
    await mockAppRoutes(context);
    const json = (body: unknown) => ({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
    await context.route(`${BACKEND}/link-manifest-group/manifests`, (route) =>
      route.fulfill(json([manifest])),
    );
    await context.route(`${BACKEND}/link-media-group/medias`, (route) =>
      route.fulfill(json([media])),
    );
    await context.route('**/link-user-group/groups/**', (route) =>
      route.fulfill(json([group])),
    );

    await page.goto('/app/my-projects', { waitUntil: 'networkidle' });
    await expect(page.getByText('Mon Premier Projet')).toBeVisible();
    await expect(page.getByTestId('media-library')).toBeVisible();

    const pages: [string, string][] = [
      ['Projects', 'Mon Premier Projet'],
      ['Manifests', long],
      ['Medias', long],
      ['Groups', long],
    ];
    for (const [menu, text] of pages) {
      await page
        .getByRole('button', { name: menu, exact: true })
        .first()
        .click();
      await expect(page.getByText(text).first()).toBeVisible();
      await expect
        .poll(() => horizontalScrollers(page), { message: menu })
        .toEqual([]);
    }
  });
}
