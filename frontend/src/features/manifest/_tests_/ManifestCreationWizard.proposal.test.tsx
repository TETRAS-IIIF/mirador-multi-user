import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ManifestCreationWizard } from '../component/ManifestCreationWizard.tsx';
import type { CreationProposal } from '../../assistant/manifestProposal.ts';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';
import {
  FakeImage,
  next,
  pasteUrl,
  renderWizard,
  t,
} from './wizardTestUtils.tsx';

vi.mock('../../media/utils/utils', () => ({
  getPeerTubeThumbnailUrl: vi.fn(),
  getPeerTubeVideoID: vi.fn(),
  getYoutubeJson: vi.fn(),
  isPeerTubeVideo: vi.fn(async () => false),
  isRawVideo: vi.fn(() => false),
  isYouTubeVideo: vi.fn(() => false),
}));

const proposal = (key: number, labels: string[]): CreationProposal => ({
  key,
  title: 'Tlotzin: map [draft]',
  canvases: labels.map((label) => ({
    label,
    fromAssistant: true,
    media: [
      {
        title: label,
        value: `http://files/${label}.jpg`,
        type: MEDIA_TYPES.IMAGE,
        label: 'Visible',
      },
    ],
  })),
});

describe(
  'ManifestCreationWizard with an assistant proposal',
  { timeout: 60_000 },
  () => {
    beforeEach(() => {
      vi.stubGlobal('Image', FakeImage);
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('fills the wizard, marks drafts, and submits without the marks', async () => {
      const user = userEvent.setup({ delay: null });
      const handleSubmit = vi.fn();
      const { rerender } = renderWizard(
        <ManifestCreationWizard handleSubmit={handleSubmit} t={t} />,
      );
      // A canvas the user added before asking the assistant.
      await pasteUrl(user, 'http://files/mine.jpg');

      rerender(
        <ManifestCreationWizard
          handleSubmit={handleSubmit}
          t={t}
          proposal={proposal(1, ['f. 1', 'f. 2'])}
        />,
      );
      // The wizard shows the proposed canvases.
      expect(await screen.findAllByTestId('canvas-item')).toHaveLength(3);
      expect(screen.getAllByTestId('assistant-draft-chip')).toHaveLength(2);

      // A new proposal replaces the assistant's canvases, keeps the user's.
      rerender(
        <ManifestCreationWizard
          handleSubmit={handleSubmit}
          t={t}
          proposal={proposal(2, ['f. 1r'])}
        />,
      );
      expect(screen.getAllByTestId('canvas-item')).toHaveLength(2);
      await next(user);
      // Characters a title cannot hold are removed.
      expect(
        (
          screen.getByRole('textbox', {
            name: 'manifestTitle',
          }) as HTMLInputElement
        ).value,
      ).toBe('Tlotzin map draft');
      expect(screen.getAllByTestId('assistant-draft-chip')).toHaveLength(1);
      await next(user);
      await next(user);
      const create = screen.getByRole('button', {
        name: 'manifestWizard.create',
      });
      await waitFor(() => expect(create).toBeEnabled());
      await user.click(create);
      const [, , canvases] = handleSubmit.mock.calls[0];
      expect(
        canvases.map((c: { media: { value: string }[] }) => c.media[0].value),
      ).toEqual(['http://files/mine.jpg', 'http://files/f. 1r.jpg']);
      expect(canvases.some((c: object) => 'fromAssistant' in c)).toBe(false);
      expect(canvases.some((c: object) => 'id' in c)).toBe(false);
    });

    it('drops the draft mark on the title once the user edits it', async () => {
      const user = userEvent.setup({ delay: null });
      renderWizard(
        <ManifestCreationWizard
          handleSubmit={vi.fn()}
          t={t}
          proposal={{
            key: 1,
            title: 'Codex',
            canvases: proposal(1, ['f. 1']).canvases,
          }}
        />,
      );
      await next(user);
      expect(screen.getAllByTestId('assistant-draft-chip')).toHaveLength(1);
      await user.click(screen.getByRole('textbox', { name: 'manifestTitle' }));
      await user.paste(' Xolotl');
      expect(screen.queryByTestId('assistant-draft-chip')).toBeNull();
    });
  },
);
