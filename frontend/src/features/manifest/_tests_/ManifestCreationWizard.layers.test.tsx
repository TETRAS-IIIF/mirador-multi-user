import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ManifestCreationWizard } from '../component/ManifestCreationWizard.tsx';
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

describe('ManifestCreationWizard layers', { timeout: 60_000 }, () => {
  beforeEach(() => {
    vi.stubGlobal('Image', FakeImage);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('submits a labelled canvas with layers, default first', async () => {
    const user = userEvent.setup({ delay: null });
    const handleSubmit = vi.fn();
    renderWizard(<ManifestCreationWizard handleSubmit={handleSubmit} t={t} />);

    await pasteUrl(user, 'http://caddy/h/vis.jpg');
    await next(user);
    const label = screen.getByRole('textbox', { name: 'canvasLabel' });
    // Prefilled from the file name.
    expect((label as HTMLInputElement).value).toBe('vis');
    await user.clear(label);
    await user.click(label);
    await user.paste('f. 1');
    await user.click(screen.getByRole('button', { name: 'addLayer' }));

    const layers = await screen.findAllByTestId('canvas-layer');
    expect(layers).toHaveLength(2);
    fireEvent.change(
      within(layers[1]).getByRole('textbox', { name: 'mediaLink' }),
      { target: { value: 'http://caddy/h/ir.jpg' } },
    );
    await user.click(
      within(layers[0]).getByRole('textbox', { name: 'layerLabel' }),
    );
    await user.paste('Visible');
    await user.click(
      within(layers[1]).getByRole('textbox', { name: 'layerLabel' }),
    );
    await user.paste('Infrared');
    // Make the infrared layer the default one.
    await user.click(
      within(layers[1]).getByRole('radio', { name: 'defaultLayer' }),
    );

    await next(user);
    await user.click(screen.getByRole('textbox', { name: 'manifestTitle' }));
    await user.paste('Tlotzin');
    await next(user);
    await next(user);
    const create = screen.getByRole('button', {
      name: 'manifestWizard.create',
    });
    await waitFor(() => expect(create).toBeEnabled());
    await user.click(create);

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
    const user = userEvent.setup({ delay: null });
    renderWizard(<ManifestCreationWizard handleSubmit={vi.fn()} t={t} />);
    await pasteUrl(user, 'http://caddy/h/p.jpg');
    await next(user);
    expect(screen.queryByRole('radio', { name: 'defaultLayer' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'layerLabel' })).toBeNull();
  });

  it('sends the image size read by the browser', async () => {
    const user = userEvent.setup({ delay: null });
    const handleSubmit = vi.fn();
    renderWizard(<ManifestCreationWizard handleSubmit={handleSubmit} t={t} />);
    await pasteUrl(user, 'https://images.example.org/p.jpg');
    await next(user);
    await next(user);
    await user.click(screen.getByRole('textbox', { name: 'manifestTitle' }));
    await user.paste('Codex');
    await next(user);
    await next(user);
    const create = screen.getByRole('button', {
      name: 'manifestWizard.create',
    });
    await waitFor(() => expect(create).toBeEnabled());
    await user.click(create);

    await waitFor(() => expect(handleSubmit).toHaveBeenCalledTimes(1));
    const canvases = handleSubmit.mock.calls[0][2];
    expect(canvases[0].media[0]).toMatchObject({ width: 4000, height: 3000 });
  });
});
