import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

vi.mock('../mirador/api/annotationApi.ts', () => ({
  listAnnotations: vi.fn(),
  listBatches: vi.fn(async () => []),
  acceptAnnotation: vi.fn(async () => ({})),
  deleteAnnotation: vi.fn(async () => ({ deleted: 1 })),
  acceptAnnotations: vi.fn(async () => ({})),
  deleteAnnotations: vi.fn(async () => ({})),
}));
vi.mock('./viewerBridge.ts', () => ({
  refreshCanvas: vi.fn(async () => undefined),
  showAnnotation: vi.fn(),
}));
vi.mock('./draftsState.ts', () => ({ setShowDrafts: vi.fn() }));

import * as annotationApi from '../mirador/api/annotationApi.ts';
import * as bridge from './viewerBridge.ts';
import * as draftsState from './draftsState.ts';
import { canvasLabel, canvasOfPage } from './reviewQueue.ts';
import { DraftReviewDialog } from './components/DraftReviewDialog.tsx';

const C1 = 'https://example.org/canvas/1';
const C2 = 'https://example.org/canvas/2';

const draft = (
  id: string,
  canvas: string,
  batchId: number,
  text: string,
  tags: string[],
) => ({
  id,
  rowId: 1,
  projectId: 7,
  annotationPageId: `${canvas}/annotationPage`,
  status: 'draft' as const,
  origin: 'ai' as const,
  batchId,
  model: 'claude-opus-5-5',
  editedByHuman: false,
  content: {
    target: `${canvas}#xywh=1,2,3,4`,
    body: [
      { purpose: 'describing', value: `<p>${text}</p>` },
      ...tags.map((value) => ({ purpose: 'tagging', value })),
    ],
  },
});

const viewer = {
  store: {
    getState: () => ({
      manifests: {
        m: {
          json: {
            items: [
              { id: C1, label: { en: ['folio 1r'] } },
              { id: C2, label: { none: ['folio 1v'] } },
            ],
          },
        },
      },
    }),
  },
};

const renderDialog = (
  onClose = vi.fn(),
  onChanged = vi.fn(),
  draftsShown = true,
) => {
  render(
    <DraftReviewDialog
      open
      onClose={onClose}
      projectId={7}
      viewer={viewer}
      showDrafts={() => draftsShown}
      onChanged={onChanged}
    />,
  );
  return { onClose, onChanged };
};

const items = () => screen.queryAllByTestId('review-item');

/** Picks a value in an MUI select (TextField select). */
const choose = (label: string, option: string) => {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(within(screen.getByRole('listbox')).getByText(option));
};

describe('review queue helpers', () => {
  it('canvasOfPage and canvasLabel', () => {
    expect(canvasOfPage(`${C1}/annotationPage`)).toBe(C1);
    expect(canvasLabel(viewer, C1)).toBe('folio 1r');
    expect(canvasLabel(viewer, C2)).toBe('folio 1v');
    expect(canvasLabel(viewer, 'https://example.org/canvas/9')).toBe('9');
  });
});

describe('DraftReviewDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(annotationApi.listAnnotations).mockResolvedValue([
      draft('a', C1, 1, 'Date 1342', ['date']),
      draft('b', C1, 2, 'A king', ['person']),
      draft('c', C2, 2, 'Tenochtitlan', ['place', 'date']),
    ]);
  });

  it('lists every draft of the project, with its canvas', async () => {
    renderDialog();
    await waitFor(() => expect(items()).toHaveLength(3));
    expect(annotationApi.listAnnotations).toHaveBeenCalledWith({
      projectId: 7,
      status: 'draft',
    });
    expect(items()[2]).toHaveTextContent('Tenochtitlan');
    expect(items()[2]).toHaveTextContent('folio 1v');
  });

  it('filters by canvas, batch and tag', async () => {
    renderDialog();
    await waitFor(() => expect(items()).toHaveLength(3));
    choose('reviewQueue.tag', 'date');
    expect(items()).toHaveLength(2);
    choose('reviewQueue.canvas', 'folio 1v');
    expect(items()).toHaveLength(1);
    choose('reviewQueue.tag', 'reviewQueue.all');
    choose('reviewQueue.batch', '#2');
    expect(items()).toHaveLength(1);
    expect(items()[0]).toHaveTextContent('Tenochtitlan');
  });

  it('names the batches by their title, in the filter and on each draft', async () => {
    vi.mocked(annotationApi.listBatches).mockResolvedValueOnce([
      {
        id: 2,
        projectId: 7,
        kind: 'chat',
        title: 'Places of the codex',
        model: 'claude-opus-5-5',
        instructions: null,
        status: 'done',
        createdAt: '2026-11-29T10:00:00.000Z',
      },
    ]);
    renderDialog();
    await waitFor(() =>
      expect(items()[2]).toHaveTextContent('Places of the codex · #2'),
    );
    // The model stays on the draft rows.
    expect(items()[2]).toHaveTextContent('claude-opus-5-5');
    fireEvent.mouseDown(
      screen.getByRole('combobox', { name: 'reviewQueue.batch' }),
    );
    const options = within(screen.getByRole('listbox'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toContainEqual(
      expect.stringMatching(/^Places of the codex · #2 · /),
    );
    expect(options).toContain('#1');
  });

  it('accepts and rejects one draft, and refreshes its canvas', async () => {
    const { onChanged } = renderDialog();
    await waitFor(() => expect(items()).toHaveLength(3));
    fireEvent.click(within(items()[0]).getByText('assistant.accept'));
    await waitFor(() => expect(items()).toHaveLength(2));
    expect(annotationApi.acceptAnnotation).toHaveBeenCalledWith(7, 'a');
    expect(bridge.refreshCanvas).toHaveBeenCalledWith(
      viewer,
      7,
      C1,
      expect.any(Function),
    );
    expect(onChanged).toHaveBeenCalled();
    fireEvent.click(within(items()[0]).getByText('assistant.reject'));
    await waitFor(() => expect(items()).toHaveLength(1));
    expect(annotationApi.deleteAnnotation).toHaveBeenCalledWith(7, 'b');
  });

  it('works from the keyboard: J / K, A, R, S', async () => {
    const { onClose } = renderDialog();
    await waitFor(() => expect(items()).toHaveLength(3));
    const list = screen.getByTestId('review-list');
    fireEvent.keyDown(list, { key: 'j' });
    expect(items()[1]).toHaveAttribute('aria-current', 'true');
    fireEvent.keyDown(list, { key: 'a' });
    await waitFor(() => expect(items()).toHaveLength(2));
    expect(annotationApi.acceptAnnotation).toHaveBeenCalledWith(7, 'b');
    fireEvent.keyDown(list, { key: 'k' });
    fireEvent.keyDown(list, { key: 'r' });
    await waitFor(() => expect(items()).toHaveLength(1));
    expect(annotationApi.deleteAnnotation).toHaveBeenCalledWith(7, 'a');
    fireEvent.keyDown(screen.getByTestId('review-list'), { key: 's' });
    expect(onClose).toHaveBeenCalled();
    // Shows the draft itself: its canvas, with drafts, then zoom and select.
    await waitFor(() =>
      expect(bridge.showAnnotation).toHaveBeenCalledWith(viewer, {
        id: 'c',
        canvasId: C2,
        target: `${C2}#xywh=1,2,3,4`,
      }),
    );
    expect(bridge.refreshCanvas).toHaveBeenCalledWith(
      viewer,
      7,
      C2,
      expect.any(Function),
    );
    expect(draftsState.setShowDrafts).not.toHaveBeenCalled();
  });

  it('Show displays the drafts first when the project hides them', async () => {
    renderDialog(vi.fn(), vi.fn(), false);
    await waitFor(() => expect(items()).toHaveLength(3));
    fireEvent.click(
      within(items()[0]).getByRole('button', { name: 'reviewQueue.show' }),
    );
    expect(draftsState.setShowDrafts).toHaveBeenCalledWith(7, true);
    await waitFor(() =>
      expect(bridge.showAnnotation).toHaveBeenCalledWith(
        viewer,
        expect.objectContaining({ id: 'a', canvasId: C1 }),
      ),
    );
    // The refreshed canvas includes drafts.
    const showDrafts = vi.mocked(bridge.refreshCanvas).mock.calls[0][3];
    expect(showDrafts()).toBe(true);
  });

  it('accepts the filtered list in one request after confirmation', async () => {
    renderDialog();
    await waitFor(() => expect(items()).toHaveLength(3));
    choose('reviewQueue.canvas', 'folio 1r');
    fireEvent.click(screen.getByText('reviewQueue.acceptAll'));
    expect(annotationApi.acceptAnnotations).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('reviewQueue.confirm'));
    await waitFor(() =>
      expect(annotationApi.acceptAnnotations).toHaveBeenCalledWith({
        projectId: 7,
        status: 'draft',
        annotationPageId: `${C1}/annotationPage`,
      }),
    );
  });

  it('accepts only the selected drafts', async () => {
    const { onChanged } = renderDialog();
    await waitFor(() => expect(items()).toHaveLength(3));
    const boxes = () => screen.getAllByLabelText('reviewQueue.select');
    fireEvent.click(boxes()[0]);
    fireEvent.click(boxes()[2]);
    expect(items()[0]).toHaveAttribute('aria-selected', 'true');
    expect(items()[1]).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('reviewQueue.selected')).toBeInTheDocument();
    fireEvent.click(screen.getByText('reviewQueue.acceptSelected'));
    fireEvent.click(screen.getByText('reviewQueue.confirm'));
    await waitFor(() =>
      expect(annotationApi.acceptAnnotation).toHaveBeenCalledTimes(2),
    );
    expect(annotationApi.acceptAnnotation).toHaveBeenCalledWith(7, 'a');
    expect(annotationApi.acceptAnnotation).toHaveBeenCalledWith(7, 'c');
    expect(annotationApi.acceptAnnotations).not.toHaveBeenCalled();
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it('selects from the keyboard with X, and all shown with the header box', async () => {
    renderDialog();
    await waitFor(() => expect(items()).toHaveLength(3));
    const list = screen.getByTestId('review-list');
    fireEvent.keyDown(list, { key: 'j' });
    fireEvent.keyDown(list, { key: 'x' });
    expect(items()[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(list, { key: 'x' });
    expect(items()[1]).toHaveAttribute('aria-selected', 'false');

    choose('reviewQueue.canvas', 'folio 1r');
    fireEvent.click(screen.getByLabelText('reviewQueue.selectAll'));
    expect(items()).toHaveLength(2);
    expect(
      items().every((i) => i.getAttribute('aria-selected') === 'true'),
    ).toBe(true);
    // Whole filtered list selected, no tag filter: one server request.
    fireEvent.click(screen.getByText('reviewQueue.rejectSelected'));
    fireEvent.click(screen.getByText('reviewQueue.confirm'));
    await waitFor(() =>
      expect(annotationApi.deleteAnnotations).toHaveBeenCalledWith({
        projectId: 7,
        status: 'draft',
        annotationPageId: `${C1}/annotationPage`,
      }),
    );
    expect(annotationApi.deleteAnnotation).not.toHaveBeenCalled();
  });

  it('ignores selected drafts hidden by a filter', async () => {
    renderDialog();
    await waitFor(() => expect(items()).toHaveLength(3));
    const boxes = () => screen.getAllByLabelText('reviewQueue.select');
    fireEvent.click(boxes()[0]); // a, folio 1r
    fireEvent.click(boxes()[2]); // c, folio 1v
    choose('reviewQueue.canvas', 'folio 1v');
    fireEvent.click(screen.getByText('reviewQueue.acceptSelected'));
    fireEvent.click(screen.getByText('reviewQueue.confirm'));
    await waitFor(() =>
      expect(annotationApi.acceptAnnotations).toHaveBeenCalledWith({
        projectId: 7,
        status: 'draft',
        annotationPageId: `${C2}/annotationPage`,
      }),
    );
    expect(annotationApi.acceptAnnotation).not.toHaveBeenCalled();
  });

  it('with a tag filter, rejects exactly the listed drafts', async () => {
    renderDialog();
    await waitFor(() => expect(items()).toHaveLength(3));
    choose('reviewQueue.tag', 'date');
    fireEvent.click(screen.getByText('reviewQueue.rejectAll'));
    fireEvent.click(screen.getByText('reviewQueue.confirm'));
    await waitFor(() =>
      expect(annotationApi.deleteAnnotation).toHaveBeenCalledTimes(2),
    );
    expect(annotationApi.deleteAnnotation).toHaveBeenCalledWith(7, 'a');
    expect(annotationApi.deleteAnnotation).toHaveBeenCalledWith(7, 'c');
    expect(annotationApi.deleteAnnotations).not.toHaveBeenCalled();
  });
});
