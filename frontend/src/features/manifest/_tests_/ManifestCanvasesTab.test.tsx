import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import {
  type CountAnnotations,
  ManifestCanvasesTab,
} from '../component/ManifestCanvasesTab.tsx';
import { useManifestCanvasEditor } from '../hooks/useManifestCanvasEditor.ts';
import type { ResolveMedia } from '../utils/manifestCanvases.ts';
import { FakeImage } from './wizardTestUtils.tsx';

vi.mock('../../media/utils/utils', () => ({
  getPeerTubeThumbnailUrl: vi.fn(),
  getPeerTubeVideoID: vi.fn(),
  getYoutubeJson: vi.fn(),
  isPeerTubeVideo: vi.fn(async () => false),
  isRawVideo: vi.fn(() => false),
  isYouTubeVideo: vi.fn(() => false),
}));

/** The key, with its options, so labels can be told apart. */
const t = ((key: string, options?: Record<string, unknown>) =>
  options && 'index' in options
    ? `${key}:${options.index}`
    : options && 'count' in options
      ? `${key}:${options.label}:${options.count}`
      : key) as never;

const BASE = 'http://caddy/abc/Codex.json';
const canvas = (n: number) => ({
  id: `${BASE}/canvas/${n}`,
  type: 'Canvas',
  width: 400,
  height: 300,
  label: { en: [`p${n}`] },
  items: [
    {
      id: `${BASE}/canvas/${n}/annotation-page/1`,
      type: 'AnnotationPage',
      items: [
        {
          id: `${BASE}/canvas/${n}/annotation/1`,
          type: 'Annotation',
          motivation: 'painting',
          target: `${BASE}/canvas/${n}`,
          body: {
            id: `http://caddy/h/p${n}.jpg`,
            type: 'Image',
            width: 400,
            height: 300,
          },
        },
      ],
    },
  ],
});
const manifest = {
  '@context': 'https://iiif.io/api/presentation/3/context.json',
  id: `${BASE}/`,
  type: 'Manifest',
  label: { en: ['Codex'] },
  items: [canvas(1), canvas(2), canvas(3)],
};

interface HarnessProps {
  linked?: boolean;
  save: (json: Record<string, unknown>) => Promise<void>;
  countAnnotations?: CountAnnotations;
}

const resolveMedia: ResolveMedia = async () => {
  throw new Error('not expected');
};

const Harness = ({
  linked = false,
  save,
  countAnnotations = async () => 0,
}: HarnessProps) => {
  const editor = useManifestCanvasEditor();
  const { load } = editor;
  useEffect(() => {
    if (!linked) load(manifest);
  }, [linked, load]);
  return (
    <ManifestCanvasesTab
      editor={editor}
      linked={linked}
      save={save}
      resolveMedia={resolveMedia}
      countAnnotations={countAnnotations}
      t={t}
    />
  );
};

const ids = (json: Record<string, unknown>) =>
  (json.items as { id: string }[]).map((c) => c.id);

describe('ManifestCanvasesTab', { timeout: 30_000 }, () => {
  beforeEach(() => {
    vi.stubGlobal('Image', FakeImage);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows a read-only message for a linked manifest', () => {
    const save = vi.fn();
    render(<Harness linked save={save} />);
    expect(screen.getByTestId('canvases-read-only')).toHaveTextContent(
      'manifestCanvases.linkedReadOnly',
    );
    expect(screen.queryByTestId('canvas-list-editor')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'manifestCanvases.save' }),
    ).toBeNull();
  });

  it('saves the new order, keeping canvas ids', async () => {
    const user = userEvent.setup({ delay: null });
    const save = vi.fn<HarnessProps['save']>(async () => undefined);
    render(<Harness save={save} />);
    const saveButton = await screen.findByRole('button', {
      name: 'manifestCanvases.save',
    });
    expect(saveButton).toBeDisabled();
    await user.click(
      screen.getByRole('button', { name: 'manifestWizard.moveCanvasUp:3' }),
    );
    expect(saveButton).toBeEnabled();
    await user.click(saveButton);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(ids(save.mock.calls[0][0])).toEqual([
      `${BASE}/canvas/1`,
      `${BASE}/canvas/3`,
      `${BASE}/canvas/2`,
    ]);
    expect(await screen.findByText('manifestCanvases.saved')).toBeVisible();
  });

  it('warns before removing a canvas with annotations', async () => {
    const user = userEvent.setup({ delay: null });
    const save = vi.fn<HarnessProps['save']>(async () => undefined);
    const countAnnotations = vi.fn(async () => 4);
    render(<Harness save={save} countAnnotations={countAnnotations} />);
    await user.click(
      await screen.findByRole('button', { name: 'canvasRemoving:2' }),
    );
    await user.click(
      screen.getByRole('button', { name: 'manifestCanvases.save' }),
    );
    expect(
      await screen.findByText('manifestCanvases.removeWarning:p2:4'),
    ).toBeVisible();
    expect(countAnnotations).toHaveBeenCalledWith(`${BASE}/canvas/2`);
    expect(save).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', { name: 'manifestCanvases.removeAndSave' }),
    );
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(ids(save.mock.calls[0][0])).toEqual([
      `${BASE}/canvas/1`,
      `${BASE}/canvas/3`,
    ]);
  });

  it('keeps the edits and offers Retry when the save fails', async () => {
    const user = userEvent.setup({ delay: null });
    const save = vi
      .fn<(json: Record<string, unknown>) => Promise<void>>()
      .mockRejectedValueOnce(new Error('500'))
      .mockResolvedValueOnce(undefined);
    render(<Harness save={save} />);
    await user.click(
      await screen.findByRole('button', {
        name: 'manifestWizard.moveCanvasUp:2',
      }),
    );
    await user.click(
      screen.getByRole('button', { name: 'manifestCanvases.save' }),
    );
    expect(
      await screen.findByText('manifestCanvases.saveFailed'),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'retry' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(ids(save.mock.calls[1][0])).toEqual([
      `${BASE}/canvas/2`,
      `${BASE}/canvas/1`,
      `${BASE}/canvas/3`,
    ]);
  });
});
