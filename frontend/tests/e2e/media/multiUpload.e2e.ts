import { BrowserContext, expect, Page, test } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { mockLogin } from '../helpers/auth';
import { mockAppRoutes } from '../helpers/routes';

const backendUrl = process.env.VITE_BACKEND_URL || 'http://localhost:3000';

const png = (name: string) => ({
  name,
  mimeType: 'image/png',
  buffer: Buffer.from('not really a png'),
});

/**
 * Fakes the upload endpoint, records the uploaded file names and the highest
 * number of uploads running at the same time.
 */
async function mockUploads(context: BrowserContext) {
  const state = { names: [] as string[], running: 0, maxRunning: 0, lists: 0 };

  await context.route(`${backendUrl}/link-media-group/medias`, async (route) => {
    state.lists++;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '[]',
    });
  });

  await context.route(
    `${backendUrl}/link-media-group/media/upload`,
    async (route) => {
      state.running++;
      state.maxRunning = Math.max(state.maxRunning, state.running);
      const body = route.request().postDataBuffer()?.toString('latin1') ?? '';
      const name = /filename="([^"]+)"/.exec(body)?.[1] ?? '?';
      state.names.push(name);
      await new Promise((resolve) => setTimeout(resolve, 150));
      state.running--;
      if (name === 'refused.png') {
        await route.fulfill({ status: 500, body: '{}' });
        return;
      }
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ id: state.names.length, title: name }),
      });
    },
  );
  return state;
}

async function openMediaPage(page: Page) {
  await page.goto('/app/my-projects', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^medias$/i }).click();
  await expect(page.getByTestId('media-drop-zone')).toBeVisible();
}

test.describe('upload several media at once', () => {
  test.beforeEach(async ({ context, page }) => {
    await mockLogin(context, page, { withTermsValidated: true });
    await mockAppRoutes(context);
  });

  test('file picker uploads every selected file, one at a time', async ({
    context,
    page,
  }) => {
    const state = await mockUploads(context);
    await openMediaPage(page);
    const listsBefore = state.lists;

    await page
      .getByTestId('media-file-input')
      .first()
      .setInputFiles([png('a.png'), png('b.png'), png('refused.png'), {
        name: 'clip.mp4',
        mimeType: 'video/mp4',
        buffer: Buffer.from('video'),
      }, {
        name: 'logo.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from('<svg/>'),
      }]);

    await expect(page.getByText('2 media uploaded')).toBeVisible();
    await expect(page.getByText('3 files not uploaded:')).toBeVisible();
    await expect(page.getByText(/clip\.mp4: unsupported type/)).toBeVisible();
    await expect(page.getByText(/logo\.svg: unsupported type/)).toBeVisible();
    await expect(page.getByText('refused.png: server error')).toBeVisible();
    expect(state.names).toEqual(['a.png', 'b.png', 'refused.png']);
    expect(state.maxRunning).toBe(1);
    // The media list is reloaded once, after the whole batch.
    expect(state.lists - listsBefore).toBe(1);
  });

  test('dropping files on the media list uploads them', async ({
    context,
    page,
  }) => {
    const state = await mockUploads(context);
    await openMediaPage(page);

    const dataTransfer = await page.evaluateHandle(() => {
      const transfer = new DataTransfer();
      for (const name of ['d1.png', 'd2.png']) {
        transfer.items.add(new File(['x'], name, { type: 'image/png' }));
      }
      return transfer;
    });
    const zone = page.getByTestId('media-drop-zone');
    await zone.dispatchEvent('dragenter', { dataTransfer });
    await expect(page.getByText('Drop files or folders to upload')).toBeVisible();
    await zone.dispatchEvent('drop', { dataTransfer });

    await expect(page.getByText('2 media uploaded')).toBeVisible();
    expect(state.names).toEqual(['d1.png', 'd2.png']);
  });

  test('folder picker uploads the files of the folder and its subfolders', async ({
    context,
    page,
  }) => {
    const state = await mockUploads(context);
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-folder-'));
    fs.mkdirSync(path.join(folder, 'annex'));
    fs.writeFileSync(path.join(folder, 'p01.png'), 'x');
    fs.writeFileSync(path.join(folder, 'annex', 'a01.png'), 'x');
    fs.writeFileSync(path.join(folder, '.DS_Store'), 'x');

    await openMediaPage(page);
    await page.getByTestId('media-folder-input').first().setInputFiles(folder);

    await expect(page.getByText('2 media uploaded')).toBeVisible();
    expect(state.names.sort()).toEqual(['a01.png', 'p01.png']);
    fs.rmSync(folder, { recursive: true, force: true });
  });
});
