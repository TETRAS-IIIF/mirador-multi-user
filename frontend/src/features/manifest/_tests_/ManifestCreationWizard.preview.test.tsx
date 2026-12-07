import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ManifestCreationWizard } from '../component/ManifestCreationWizard.tsx';
import { Media } from '../../media/types/types.ts';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import {
  ManifestSaveError,
  type CreationInput,
  type CreationPreview,
} from '../validation/manifestValidation.ts';
import { FakeImage, next, renderWizard, t } from './wizardTestUtils.tsx';

vi.mock('../../media/utils/utils', () => ({
  getPeerTubeThumbnailUrl: vi.fn(),
  getPeerTubeVideoID: vi.fn(),
  getYoutubeJson: vi.fn(),
  isPeerTubeVideo: vi.fn(async () => false),
  isRawVideo: vi.fn(() => false),
  isYouTubeVideo: vi.fn(() => false),
}));
vi.mock('../../../utils/customHooks/useAdminSettings.ts', () => ({
  useAdminSettings: () => ({ data: undefined }),
}));

// The viewer itself: Mirador does not run in happy-dom.
const getMiradorViewer = vi.hoisted(() => vi.fn());
vi.mock('../../mirador/MiradorUtils.ts', () => ({
  getMiradorViewer,
  MiradorMode: { PREVIEW: 'preview' },
}));
vi.mock('../../mirador/style/mirador.css', () => ({}));

vi.stubEnv('VITE_CADDY_URL', 'http://caddy');

const library = [
  { id: 1, title: 'p01.jpg', hash: 'h1', path: 'p01.jpg', url: '' },
].map((m) => ({ ...m, mediaTypes: MEDIA_TYPES.IMAGE }) as unknown as Media);

const built = {
  id: 'https://files/x/Codex.json/',
  type: 'Manifest',
  label: { en: ['Codex'] },
  items: [],
};

const toLastSteps = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('checkbox', { name: 'p01.jpg' }));
  await next(user);
  await next(user);
  await user.click(screen.getByRole('textbox', { name: 'manifestTitle' }));
  await user.paste('Codex');
  await next(user);
};

describe(
  'ManifestCreationWizard preview and checks',
  { timeout: 60_000 },
  () => {
    const unmount = vi.fn();
    beforeEach(() => {
      vi.stubGlobal('Image', FakeImage);
      getMiradorViewer.mockReset().mockReturnValue({ unmount });
      unmount.mockReset();
    });
    afterEach(() => vi.unstubAllGlobals());

    it('previews the manifest MMU would build in a read-only viewer', async () => {
      const user = userEvent.setup({ delay: null });
      const previewCreation = vi.fn<
        (input: CreationInput, signal: AbortSignal) => Promise<CreationPreview>
      >(async () => ({
        manifest: built,
        validation: { valid: true, version: 3, issues: [] },
      }));
      renderWizard(
        <ManifestCreationWizard
          handleSubmit={vi.fn()}
          t={t}
          medias={library}
          previewCreation={previewCreation}
        />,
      );
      await toLastSteps(user);
      const open = screen.getByRole('button', { name: 'manifestPreview.open' });
      await waitFor(() => expect(open).toBeEnabled(), { timeout: 3000 });
      // Built from what the wizard would send, without its own marks.
      expect(previewCreation).toHaveBeenCalledTimes(1);
      expect(previewCreation.mock.calls[0][0]).toEqual({
        manifestThumbnail: '',
        title: 'Codex',
        canvases: [
          expect.objectContaining({
            label: 'p01',
            media: [expect.objectContaining({ value: expect.any(String) })],
          }),
        ],
      });
      expect(previewCreation.mock.calls[0][0].canvases[0]!).not.toHaveProperty(
        'id',
      );

      await user.click(open);
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getByText('manifestPreview.readOnly')).toBeTruthy();
      expect(
        within(dialog).getByTestId('manifest-preview-viewer'),
      ).toBeTruthy();
      // The preview mode: the JSON given, no project, no plugin.
      await waitFor(() => expect(getMiradorViewer).toHaveBeenCalledTimes(1));
      const [mode, containerId, , params] = getMiradorViewer.mock.calls[0];
      expect(mode).toBe('preview');
      expect(document.getElementById(containerId)).toBeTruthy();
      expect(params).toEqual({ manifest: built });

      await user.click(
        within(dialog).getByRole('button', { name: 'manifestPreview.close' }),
      );
      await waitFor(() => expect(unmount).toHaveBeenCalled());
    });

    it('lists the issues at the last step and still lets the user create', async () => {
      const user = userEvent.setup({ delay: null });
      const handleSubmit = vi.fn();
      renderWizard(
        <ManifestCreationWizard
          handleSubmit={handleSubmit}
          t={t}
          medias={library}
          previewCreation={async () => ({
            manifest: built,
            validation: {
              valid: false,
              version: 3,
              issues: [
                {
                  severity: 'error',
                  code: 'missing-dimensions',
                  path: '/items/0',
                  message: 'Canvas 1 has no size.',
                },
              ],
            },
          })}
        />,
      );
      await toLastSteps(user);
      await next(user);
      const errors = await screen.findByTestId(
        'manifest-issues-error',
        {},
        { timeout: 3000 },
      );
      expect(
        within(errors).getByText('manifestIssues.codes.missing-dimensions'),
      ).toBeTruthy();
      const create = screen.getByRole('button', {
        name: 'manifestWizard.create',
      });
      expect(create).toBeEnabled();
      await user.click(create);
      expect(handleSubmit).toHaveBeenCalled();
    });

    it('shows the issues of a creation refused by MMU', async () => {
      const user = userEvent.setup({ delay: null });
      const handleSubmit = vi.fn(async () => {
        throw new ManifestSaveError(
          'The manifest is not valid IIIF: …',
          400,
          {
            valid: false,
            version: 3,
            issues: [
              {
                severity: 'error',
                code: 'missing-label',
                path: '/label',
                message: 'The manifest has no "label".',
              },
            ],
          },
          true,
        );
      });
      renderWizard(
        <ManifestCreationWizard
          handleSubmit={handleSubmit}
          t={t}
          medias={library}
        />,
      );
      await toLastSteps(user);
      await next(user);
      const create = screen.getByRole('button', {
        name: 'manifestWizard.create',
      });
      await waitFor(() => expect(create).toBeEnabled());
      await user.click(create);
      const failed = await screen.findByTestId('manifest-create-failed');
      expect(within(failed).getByText('manifestIssues.refused')).toBeTruthy();
      expect(
        within(failed).getByText('manifestIssues.codes.missing-label'),
      ).toBeTruthy();
    });
  },
);
