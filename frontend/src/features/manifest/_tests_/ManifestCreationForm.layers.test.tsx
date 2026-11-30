import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../test/test-utils';
import { ManifestCreationForm } from '../component/ManifestCreationForm.tsx';

vi.mock('../../media/utils/utils', () => ({
  getPeerTubeThumbnailUrl: vi.fn(),
  getPeerTubeVideoID: vi.fn(),
  getYoutubeJson: vi.fn(),
  isPeerTubeVideo: vi.fn(async () => false),
  isRawVideo: vi.fn(() => false),
  isYouTubeVideo: vi.fn(() => false),
}));

const t = ((key: string) => key) as never;

describe('ManifestCreationForm layers', () => {
  it('submits a labelled canvas with layers, default first', async () => {
    const user = userEvent.setup();
    const handleSubmit = vi.fn();
    renderWithProviders(
      <ManifestCreationForm handleSubmit={handleSubmit} t={t} />,
    );

    await user.type(
      screen.getByRole('textbox', { name: 'manifestTitle' }),
      'Tlotzin',
    );
    await user.click(screen.getByRole('button', { name: 'addNewCanvas' }));
    await user.type(
      screen.getByRole('textbox', { name: 'canvasLabel' }),
      'f. 1',
    );

    fireEvent.change(screen.getByRole('textbox', { name: 'mediaLink' }), {
      target: { value: 'http://caddy/h/vis.jpg' },
    });
    await user.click(screen.getByRole('button', { name: 'addLayer' }));

    const layers = await screen.findAllByTestId('canvas-layer');
    expect(layers).toHaveLength(2);
    fireEvent.change(
      within(layers[1]).getByRole('textbox', { name: 'mediaLink' }),
      {
        target: { value: 'http://caddy/h/ir.jpg' },
      },
    );
    await user.type(
      within(layers[0]).getByRole('textbox', { name: 'layerLabel' }),
      'Visible',
    );
    await user.type(
      within(layers[1]).getByRole('textbox', { name: 'layerLabel' }),
      'Infrared',
    );
    // Make the infrared layer the default one.
    await user.click(
      within(layers[1]).getByRole('radio', { name: 'defaultLayer' }),
    );

    await user.click(
      screen.getByRole('button', { name: 'actionsDial.create' }),
    );

    expect(handleSubmit).toHaveBeenCalledTimes(1);
    const [, title, canvases] = handleSubmit.mock.calls[0];
    expect(title).toBe('Tlotzin');
    expect(canvases).toHaveLength(1);
    expect(canvases[0].label).toBe('f. 1');
    expect(
      canvases[0].media.map((m: { value: string; label?: string }) => [
        m.value,
        m.label,
      ]),
    ).toEqual([
      ['http://caddy/h/ir.jpg', 'Infrared'],
      ['http://caddy/h/vis.jpg', 'Visible'],
    ]);
  });

  it('shows no layer controls on a single-media canvas', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ManifestCreationForm handleSubmit={vi.fn()} t={t} />);
    await user.click(screen.getByRole('button', { name: 'addNewCanvas' }));
    expect(screen.queryByRole('radio', { name: 'defaultLayer' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'layerLabel' })).toBeNull();
  });
});
