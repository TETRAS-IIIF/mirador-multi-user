import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';
import { mockProjects, mockUser } from '../helpers/data';
import { BACKEND_URL, mockSettings } from '../helpers/settings';

/**
 * The Snapshots tab of the project dialog: cards, details in place of the
 * list, delete confirmation. And the Explore tab: pick a snapshot, edit its
 * card, list it. The backend is mocked.
 */
const long =
  'Codex of Texcoco, first pass on the whole manuscript with every gloss';
const snapshots = [
  {
    id: 1,
    title: 'New snapshot',
    hash: 'hashone',
    creator: 'Ana',
    created_at: '2026-12-02T10:00:00.000Z',
    updated_at: '2026-12-02T10:00:00.000Z',
    listed: false,
    moderation: 'ok',
  },
  {
    id: 2,
    title: long,
    hash: 'hashtwo',
    creator: 'Ana',
    created_at: '2026-12-15T10:00:00.000Z',
    updated_at: '2026-12-15T10:00:00.000Z',
    listed: true,
    moderation: 'ok',
  },
];
const project = { ...mockProjects[0], snapshots };

const card = (id: number) => ({
  id,
  hash: `hash${id}`,
  title: 'x',
  card: {
    description: 'A codex',
    tags: null,
    period: null,
    institution: null,
    authorName: 'Ana',
    rights: null,
  },
  defaulted: [],
  listed: id === 2,
  termsAcceptedAt: id === 2 ? '2026-12-15T10:00:00.000Z' : null,
  publishedAt: null,
  moderation: 'ok',
  hasContent: true,
  hasThumbnail: id === 2,
  thumbnailUrl: null,
  thumbnailCandidates: [],
  exploreEnabled: true,
});

/** Routes the project dialog calls when it opens. */
async function mockProjectDialog(context: BrowserContext) {
  await context.route(
    `${BACKEND_URL}/link-group-project/user/projects/${mockUser.id}`,
    (route) => route.fulfill({ status: 200, json: [project] }),
  );
  for (const path of [
    `/link-group-project/project/relation/${project.id}`,
    `/link-metadata-format-group/${mockUser.id}`,
    `/metadata/project/${project.id}`,
  ]) {
    await context.route(`${BACKEND_URL}${path}`, (route) =>
      route.fulfill({ status: 200, json: [] }),
    );
  }
}

/** Opens the project's dialog on its Snapshots tab, then sets the width. */
async function openSnapshotsTab(page: Page, width = 1280) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/app/projects');
  await expect(page.getByText('Mon Premier Projet').first()).toBeVisible();
  await page.getByRole('button', { name: 'Configuration' }).first().click();
  await page.getByRole('tab', { name: /snapshots/i }).click();
  await page.setViewportSize({ width, height: 800 });
}

/**
 * Parts of the tab that stick out of the dialog on the right (the dialog
 * clips them, so nothing scrolls, but they are cut off).
 */
const outsideDialog = (page: Page) =>
  page.evaluate(() => {
    const selector =
      '[data-testid="snapshot-card"], [data-testid="snapshot-details"], [data-testid="explore-tab"]';
    // The dialog: the first box around both the tabs and the tab's content.
    let dialog = document.querySelector('[role="tablist"]')?.parentElement;
    while (dialog && !dialog.querySelector(selector)) {
      dialog = dialog.parentElement;
    }
    if (!dialog) return ['no dialog'];
    const right = Math.min(
      dialog.getBoundingClientRect().right,
      window.innerWidth,
    );
    return Array.from(
      dialog.querySelectorAll<HTMLElement>(
        `${selector}, :is(${selector}) :is(button, a, input, textarea, h3)`,
      ),
    )
      .filter((el) => el.getBoundingClientRect().right > right + 1)
      .map((el) => `${el.tagName} ${el.dataset.testid ?? el.textContent}`);
  });

/** Elements that scroll sideways because their content is too wide. */
const horizontalScrollers = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"] *'))
      .filter((el) => {
        const overflowX = getComputedStyle(el).overflowX;
        return (
          (overflowX === 'auto' || overflowX === 'scroll') &&
          el.scrollWidth > el.clientWidth + 1 &&
          // The tab bar scrolls on purpose.
          !el.classList.contains('MuiTabs-scroller')
        );
      })
      .map(
        (el) =>
          `${el.tagName}.${el.className} ${el.scrollWidth}>${el.clientWidth}`,
      )
      .concat(
        document.documentElement.scrollWidth > window.innerWidth
          ? ['document']
          : [],
      ),
  );

for (const width of [1280, 360]) {
  test(`Snapshots tab: cards, details and delete (${width}px)`, async ({
    page,
    context,
  }) => {
    const backend = await mockLogin(context, page, {
      withTermsValidated: true,
    });
    await mockAppRoutes(context);
    await mockSettings(context, {
      ALLOW_PUBLISH: 'true',
      EXPLORE_ENABLED: 'true',
    });
    await mockProjectDialog(context);
    await context.route(`${BACKEND_URL}/explore/snapshots/*/card`, (route) => {
      const id = Number(route.request().url().split('/').at(-2));
      return route.fulfill({ status: 200, json: card(id) });
    });
    const deleted: string[] = [];
    await context.route(
      `${BACKEND_URL}/link-group-project/snapshot/delete/**`,
      (route) => {
        deleted.push(route.request().url());
        return route.fulfill({ status: 200, body: '' });
      },
    );

    await openSnapshotsTab(page, width);

    // Cards, newest first. Their Explore status is in the Explore tab.
    const cards = page.getByTestId('snapshot-card');
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText(long);
    await expect(page.getByTestId('snapshot-status')).toHaveCount(0);
    await expect.poll(() => horizontalScrollers(page)).toEqual([]);
    await expect.poll(() => outsideDialog(page)).toEqual([]);

    // Details replace the list; "Snapshots" goes back.
    await page.getByRole('button', { name: `Details of ${long}` }).click();
    await expect(cards).toHaveCount(0);
    await expect(
      page.getByRole('textbox', { name: 'Link', exact: true }),
    ).toHaveValue(/\/mirador\/hashtwo\/workspace\.json$/);
    await expect(page.getByRole('textbox', { name: 'Embed code' })).toHaveValue(
      /^<iframe /,
    );
    await expect(page.getByTestId('snapshot-card-editor')).toHaveCount(0);
    await expect.poll(() => horizontalScrollers(page)).toEqual([]);
    await expect.poll(() => outsideDialog(page)).toEqual([]);
    await page.getByRole('button', { name: 'Snapshots', exact: true }).click();
    await expect(cards).toHaveCount(2);

    // The ⋯ menu: Embed code opens the details on it.
    await page
      .getByRole('button', { name: 'More actions for New snapshot' })
      .click();
    await page.getByRole('menuitem', { name: 'Embed code' }).click();
    await expect(
      page.getByRole('textbox', { name: 'Embed code' }),
    ).toBeFocused();

    // Delete asks first.
    await page.getByRole('button', { name: 'Delete snapshot' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete this snapshot?' });
    await expect(dialog).toContainText('“New snapshot”');
    await dialog.getByRole('button', { name: /cancel/i }).click();
    await expect(dialog).toBeHidden();
    expect(deleted).toEqual([]);
    await page.getByRole('button', { name: 'Delete snapshot' }).click();
    await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect
      .poll(() => deleted)
      .toEqual([
        `${BACKEND_URL}/link-group-project/snapshot/delete/1/${project.id}`,
      ]);

    backend.expectNone();
  });
}

for (const width of [1280, 360]) {
  test(`Explore tab: pick a snapshot and list it (${width}px)`, async ({
    page,
    context,
  }) => {
    const backend = await mockLogin(context, page, {
      withTermsValidated: true,
    });
    await mockAppRoutes(context);
    await mockSettings(context, {
      ALLOW_PUBLISH: 'true',
      EXPLORE_ENABLED: 'true',
    });
    await mockProjectDialog(context);
    // The project's snapshots, as the backend answers them after a listing.
    const listed = new Set([2]);
    await context.route(
      `${BACKEND_URL}/link-group-project/user/projects/${mockUser.id}`,
      (route) =>
        route.fulfill({
          status: 200,
          json: [
            {
              ...project,
              rights: 'admin',
              snapshots: snapshots.map((s) => ({
                ...s,
                listed: listed.has(s.id),
              })),
            },
          ],
        }),
    );
    const view = (id: number) => ({
      ...card(id),
      listed: listed.has(id),
      hasThumbnail: true,
      termsAcceptedAt: '2026-12-15T10:00:00.000Z',
    });
    await context.route(`${BACKEND_URL}/explore/snapshots/*/card`, (route) =>
      route.fulfill({
        status: 200,
        json: view(Number(route.request().url().split('/').at(-2))),
      }),
    );
    const sent: unknown[] = [];
    await context.route(
      `${BACKEND_URL}/explore/snapshots/1/listing`,
      (route) => {
        sent.push(route.request().postDataJSON());
        listed.add(1);
        return route.fulfill({ status: 200, json: view(1) });
      },
    );

    await openSnapshotsTab(page, width);
    await page.getByRole('tab', { name: /explore/i }).click();

    // Starts on the listed snapshot.
    const picker = page.getByRole('combobox', { name: 'Snapshot' });
    const listedButton = page.getByRole('button', {
      name: 'Listed in Explore',
    });
    await expect(picker).toHaveValue(long);
    await expect(listedButton).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => horizontalScrollers(page)).toEqual([]);
    await expect.poll(() => outsideDialog(page)).toEqual([]);

    // An unsaved edit: switching to another snapshot asks first.
    const description = page.getByRole('textbox', { name: 'Description' });
    await description.fill('Edited');
    await picker.click();
    await expect(page.getByRole('option')).toHaveCount(2);
    await page.getByRole('option', { name: /New snapshot/ }).click();
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(picker).toHaveValue(long);
    await expect(description).toHaveValue('Edited');
    await picker.click();
    await page.getByRole('option', { name: /New snapshot/ }).click();
    await page.getByRole('button', { name: 'Discard' }).click();
    await expect(picker).toHaveValue('New snapshot');
    await expect(description).toHaveValue('A codex');

    // Listing it keeps it selected, and the list shows its new status.
    await expect(listedButton).toHaveAttribute('aria-pressed', 'false');
    await listedButton.click();
    await expect(listedButton).toHaveAttribute('aria-pressed', 'true');
    expect(sent).toEqual([{ listed: true, termsAccepted: true }]);
    await expect(picker).toHaveValue('New snapshot');
    await picker.click();
    await expect(
      page
        .getByRole('option', { name: /New snapshot/ })
        .getByTestId('snapshot-status'),
    ).toHaveText('Listed in Explore');

    backend.expectNone();
  });
}

test('No Explore tab when Explore is off', async ({ page, context }) => {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context, {
    ALLOW_PUBLISH: 'true',
    EXPLORE_ENABLED: 'false',
  });
  await mockProjectDialog(context);
  await openSnapshotsTab(page);
  await expect(page.getByTestId('snapshot-card')).toHaveCount(2);
  await expect(page.getByRole('tab', { name: /explore/i })).toHaveCount(0);

  backend.expectNone();
});

test('Snapshots tab with publishing off: delete only', async ({
  page,
  context,
}) => {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context, { ALLOW_PUBLISH: 'false' });
  await mockProjectDialog(context);
  await openSnapshotsTab(page);

  await expect(page.getByText(/Publishing is disabled/)).toBeVisible();
  await expect(page.getByTestId('snapshot-card')).toHaveCount(2);
  await expect(page.getByRole('button', { name: /copy link/i })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /publish a snapshot/i }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: 'More actions for New snapshot' })
    .click();
  await expect(page.getByRole('menuitem')).toHaveText(['Delete snapshot']);

  backend.expectNone();
});

for (const width of [1280, 360]) {
  test(`Snapshots tab: update a snapshot from its project (${width}px)`, async ({
    page,
    context,
  }) => {
    const backend = await mockLogin(context, page, {
      withTermsValidated: true,
    });
    await mockAppRoutes(context);
    await mockSettings(context, {
      ALLOW_PUBLISH: 'true',
      EXPLORE_ENABLED: 'true',
    });
    await mockProjectDialog(context);
    await context.route(`${BACKEND_URL}/explore/snapshots/*/card`, (route) => {
      const id = Number(route.request().url().split('/').at(-2));
      return route.fulfill({ status: 200, json: card(id) });
    });
    const sent: unknown[] = [];
    let status = 200;
    await context.route(
      `${BACKEND_URL}/link-group-project/snapshot/republish`,
      (route) => {
        sent.push(route.request().postDataJSON());
        return status === 200
          ? route.fulfill({ status, json: snapshots[1] })
          : route.fulfill({ status, json: { statusCode: status } });
      },
    );

    await openSnapshotsTab(page, width);
    await page.getByRole('button', { name: `Details of ${long}` }).click();
    const update = page.getByRole('button', { name: 'Update from project' });
    await expect(
      page.getByTestId('snapshot-details-actions').getByRole('button'),
    ).toHaveText(['Update from project', 'Rename']);
    await expect.poll(() => horizontalScrollers(page)).toEqual([]);
    await expect.poll(() => outsideDialog(page)).toEqual([]);

    // Asks first; Cancel sends nothing.
    await update.click();
    const dialog = page.getByRole('dialog', {
      name: 'Update this snapshot from the project?',
    });
    await expect(dialog).toContainText('The link and embed code stay the same');
    await expect.poll(() => horizontalScrollers(page)).toEqual([]);
    await dialog.getByRole('button', { name: /cancel/i }).click();
    await expect(dialog).toBeHidden();
    expect(sent).toEqual([]);

    // Confirmed: the route gets the snapshot and project ids.
    await update.click();
    await dialog.getByRole('button', { name: 'Update', exact: true }).click();
    await expect(
      page.getByText('Snapshot updated from the project'),
    ).toBeVisible();
    expect(sent).toEqual([{ snapshotId: 2, projectId: project.id }]);
    await expect(page.getByTestId('snapshot-details')).toBeVisible();

    // An admin took it down meanwhile.
    status = 409;
    await update.click();
    await dialog.getByRole('button', { name: 'Update', exact: true }).click();
    await expect(
      page.getByText(
        "This snapshot was taken down by an admin and can't be updated.",
      ),
    ).toBeVisible();

    backend.expectNone();
  });
}

test('Snapshots tab: a taken-down snapshot cannot be updated', async ({
  page,
  context,
}) => {
  const backend = await mockLogin(context, page, { withTermsValidated: true });
  await mockAppRoutes(context);
  await mockSettings(context, { ALLOW_PUBLISH: 'true' });
  await mockProjectDialog(context);
  // Registered after mockProjectDialog: the last matching route answers.
  await context.route(
    `${BACKEND_URL}/link-group-project/user/projects/${mockUser.id}`,
    (route) =>
      route.fulfill({
        status: 200,
        json: [
          {
            ...project,
            snapshots: [{ ...snapshots[0], moderation: 'taken_down' }],
          },
        ],
      }),
  );
  await context.route(`${BACKEND_URL}/explore/snapshots/*/card`, (route) =>
    route.fulfill({ status: 200, json: card(1) }),
  );
  await openSnapshotsTab(page);
  await page.getByRole('button', { name: 'Details of New snapshot' }).click();
  await expect(
    page.getByRole('button', { name: 'Update from project' }),
  ).toBeDisabled();
  await expect(page.getByTestId('snapshot-republish-disabled')).toHaveAttribute(
    'aria-label',
    "This snapshot was taken down by an admin and can't be updated.",
  );

  backend.expectNone();
});
