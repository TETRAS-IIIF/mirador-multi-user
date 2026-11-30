import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ManifestCreationForm } from '../component/ManifestCreationForm.tsx';
import type { CreationProposal } from '../../assistant/manifestProposal.ts';
import { MEDIA_TYPES } from '../../../utils/mmu_types.ts';

vi.mock('../../media/utils/utils', () => ({
  getPeerTubeThumbnailUrl: vi.fn(),
  getPeerTubeVideoID: vi.fn(),
  getYoutubeJson: vi.fn(),
  isPeerTubeVideo: vi.fn(async () => false),
  isRawVideo: vi.fn(() => false),
  isYouTubeVideo: vi.fn(() => false),
}));

const t = ((key: string) => key) as never;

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

describe('ManifestCreationForm with an assistant proposal', () => {
  it('fills the form, marks drafts, and submits without the marks', async () => {
    const user = userEvent.setup();
    const handleSubmit = vi.fn();
    // Plain render: rerender keeps the same form instance, as in the app.
    const { rerender } = render(
      <ManifestCreationForm handleSubmit={handleSubmit} t={t} />,
    );
    // A canvas the user built before asking the assistant.
    await user.click(screen.getByRole('button', { name: 'addNewCanvas' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'mediaLink' }), {
      target: { value: 'http://files/mine.jpg' },
    });

    rerender(
      <ManifestCreationForm
        handleSubmit={handleSubmit}
        t={t}
        proposal={proposal(1, ['f. 1', 'f. 2'])}
      />,
    );
    // Characters a title cannot hold are removed.
    expect(
      (
        screen.getByRole('textbox', {
          name: 'manifestTitle',
        }) as HTMLInputElement
      ).value,
    ).toBe('Tlotzin map draft');
    // Title + 2 canvases.
    expect(screen.getAllByTestId('assistant-draft-chip')).toHaveLength(3);

    // A new proposal replaces the assistant's canvases, keeps the user's.
    rerender(
      <ManifestCreationForm
        handleSubmit={handleSubmit}
        t={t}
        proposal={proposal(2, ['f. 1r'])}
      />,
    );
    await user.click(
      screen.getByRole('button', { name: 'actionsDial.create' }),
    );
    const [, , canvases] = handleSubmit.mock.calls[0];
    expect(
      canvases.map((c: { media: { value: string }[] }) => c.media[0].value),
    ).toEqual(['http://files/mine.jpg', 'http://files/f. 1r.jpg']);
    expect(canvases.some((c: object) => 'fromAssistant' in c)).toBe(false);
  });

  it('drops the draft mark on the title once the user edits it', async () => {
    const user = userEvent.setup();
    render(
      <ManifestCreationForm
        handleSubmit={vi.fn()}
        t={t}
        proposal={{ key: 1, title: 'Codex', canvases: [] }}
      />,
    );
    expect(screen.getAllByTestId('assistant-draft-chip')).toHaveLength(1);
    await user.type(
      screen.getByRole('textbox', { name: 'manifestTitle' }),
      ' Xolotl',
    );
    expect(screen.queryByTestId('assistant-draft-chip')).toBeNull();
  });
});
