import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

vi.mock('../mirador/api/annotationApi.ts', async () => ({
  ...(await vi.importActual<object>('../mirador/api/annotationApi.ts')),
  listAnnotations: vi.fn(),
  listBatches: vi.fn(async () => []),
  acceptAnnotation: vi.fn(async () => ({})),
  deleteAnnotation: vi.fn(async () => ({ deleted: 1 })),
  acceptAnnotations: vi.fn(async () => ({})),
  deleteAnnotations: vi.fn(async () => ({})),
  MAX_REVIEW_ACTION_IDS: 500,
  reviewActions: vi.fn(
    async (_projectId: number, _action: string, ids: string[]) => ({
      results: ids.map((id) => ({ id, ok: true })),
    }),
  ),
}));
vi.mock('./viewerBridge.ts', () => ({
  refreshCanvas: vi.fn(async () => undefined),
  showAnnotation: vi.fn(),
  viewerContext: () => ({}),
}));
vi.mock('./draftsState.ts', () => ({ setShowDrafts: vi.fn() }));
vi.mock('../annotations/reviewUndo.tsx', async () => ({
  ...(await vi.importActual<object>('../annotations/reviewUndo.tsx')),
  showUndoToast: vi.fn(),
}));

import * as annotationApi from '../mirador/api/annotationApi.ts';
import { showUndoToast } from '../annotations/reviewUndo.tsx';
import { renderWithProviders } from '../../test/test-utils.tsx';
import { summarizeDrafts } from './batchPublish.ts';
import { BatchOutcome } from './components/BatchOutcome.tsx';
import { PublishPlanCard } from './components/PublishPlanCard.tsx';
import { DraftReviewDialog } from './components/DraftReviewDialog.tsx';
import { applyJobEvent, newJob } from './jobs.ts';
import {
  type Item,
  REVISE_DRAFT_STEP,
  withRefreshedDrafts,
} from './chatItems.ts';

const C1 = 'https://example.org/canvas/1';

const row = (
  id: string,
  batchId: number,
  uncertain = false,
  confidence?: string,
) => ({
  id,
  rowId: 1,
  projectId: 7,
  annotationPageId: `${C1}/annotationPage`,
  status: 'draft' as const,
  origin: 'ai' as const,
  batchId,
  model: 'm',
  editedByHuman: false,
  content: {
    target: `${C1}#xywh=1,2,3,4`,
    ...(confidence ? { confidence } : {}),
    body: [
      { purpose: 'describing', value: `<p>Text ${id}</p>` },
      ...(uncertain
        ? [{ purpose: 'assessing', value: 'Uncertain: the date' }]
        : []),
    ],
  },
});

const list = vi.mocked(annotationApi.listAnnotations);
const accept = vi.mocked(annotationApi.acceptAnnotation);
const review = vi.mocked(annotationApi.reviewActions);
/** The ids of each review-actions request with `action`. */
const reviewed = (action: string) =>
  review.mock.calls.filter((c) => c[1] === action).map((c) => c[2]);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('batch summary', () => {
  it('splits drafts into sure and uncertain', () => {
    const s = summarizeDrafts([row('a', 3), row('b', 3, true), row('c', 3)]);
    expect(s.sure.map((d) => d.id)).toEqual(['a', 'c']);
    expect(s.uncertain.map((d) => d.id)).toEqual(['b']);
  });

  it('a rated draft is sure only when rated high', () => {
    const s = summarizeDrafts([
      row('high', 3, false, 'high'),
      row('medium', 3, false, 'medium'),
      row('low', 3, false, 'low'),
      row('unrated', 3),
      row('flagged', 3, true, 'high'),
    ]);
    expect(s.sure.map((d) => d.id)).toEqual(['high', 'unrated']);
    expect(s.uncertain.map((d) => d.id)).toEqual(['medium', 'low', 'flagged']);
  });

  it('a job remembers the batch of its drafts', () => {
    let job = newJob('r1', 'Codex');
    expect(job.batchId).toBeNull();
    job = applyJobEvent(job, {
      type: 'draft',
      annotationId: 'a',
      annotationPageId: `${C1}/annotationPage`,
      canvasId: C1,
      batchId: 12,
      annotation: {},
      cropUrl: null,
    });
    expect(job.batchId).toBe(12);
  });
});

describe('end-of-job card', () => {
  it('counts the drafts and publishes the sure ones after a confirmation', async () => {
    list.mockResolvedValue([row('a', 3), row('b', 3, true), row('c', 3)]);
    const onPublished = vi.fn();
    renderWithProviders(
      <BatchOutcome
        projectId={7}
        batchId={3}
        onReview={vi.fn()}
        onPublished={onPublished}
      />,
    );
    expect(
      await screen.findByText(
        '3 drafts · Looks confident: 2 · Check carefully: 1',
      ),
    ).toBeTruthy();
    expect(list).toHaveBeenCalledWith({
      projectId: 7,
      status: 'draft',
      batchId: 3,
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Accept the 2 confident' }),
    );
    // Nothing is published before the confirmation.
    const dialog = await screen.findByTestId('publish-confirm');
    expect(review).not.toHaveBeenCalled();
    expect(within(dialog).getByText('Accept these 2 drafts?')).toBeTruthy();

    list.mockResolvedValue([row('b', 3, true)]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Accept 2' }));
    expect(await screen.findByText('2 accepted')).toBeTruthy();
    // One request for both; the uncertain draft is left alone.
    expect(reviewed('accept')).toEqual([['a', 'c']]);
    expect(accept).not.toHaveBeenCalled();
    expect(onPublished).toHaveBeenCalled();
    expect(
      await screen.findByText(
        '1 draft · Looks confident: 0 · Check carefully: 1',
      ),
    ).toBeTruthy();
  });

  it('publishes nothing when the confirmation is cancelled', async () => {
    list.mockResolvedValue([row('a', 3)]);
    renderWithProviders(
      <BatchOutcome projectId={7} batchId={3} onReview={vi.fn()} />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Accept the confident draft' }),
    );
    fireEvent.click(
      within(await screen.findByTestId('publish-confirm')).getByRole('button', {
        name: 'Cancel',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId('publish-confirm')).toBeNull(),
    );
    expect(review).not.toHaveBeenCalled();
  });

  it('reports failures and offers to review the uncertain ones', async () => {
    list.mockResolvedValue([row('a', 3), row('c', 3), row('b', 3, true)]);
    review.mockResolvedValueOnce({
      results: [
        { id: 'a', ok: true },
        { id: 'c', ok: false, status: 409, message: 'changed' },
      ],
    });
    const onReview = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderWithProviders(
      <BatchOutcome projectId={7} batchId={3} onReview={onReview} />,
    );
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Review the draft to check carefully',
      }),
    );
    expect(onReview).toHaveBeenCalledWith(true);

    fireEvent.click(
      screen.getByRole('button', { name: 'Accept the 2 confident' }),
    );
    fireEvent.click(
      within(await screen.findByTestId('publish-confirm')).getByRole('button', {
        name: 'Accept 2',
      }),
    );
    expect((await screen.findByTestId('publish-result')).textContent).toBe(
      '1 accepted · 1 failed',
    );
  });
});

describe('publishing the sure drafts', () => {
  it('publishes only the drafts rated high (and unrated ones), in one request', async () => {
    list.mockResolvedValue([
      row('a', 3, false, 'high'),
      row('b', 3, false, 'medium'),
      row('c', 3, false, 'low'),
      row('d', 3),
      row('e', 3, false, 'high'),
    ]);
    renderWithProviders(
      <BatchOutcome projectId={7} batchId={3} onReview={vi.fn()} />,
    );
    expect(
      await screen.findByText(
        '5 drafts · Looks confident: 3 · Check carefully: 2',
      ),
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Accept the 3 confident' }),
    );
    fireEvent.click(
      within(await screen.findByTestId('publish-confirm')).getByRole('button', {
        name: 'Accept 3',
      }),
    );
    await screen.findByText('3 accepted');
    expect(review).toHaveBeenCalledTimes(1);
    expect(reviewed('accept')).toEqual([['a', 'd', 'e']]);
  });

  it('Undo puts the published drafts back to draft', async () => {
    list.mockResolvedValue([row('a', 3, false, 'high'), row('c', 3)]);
    const answer = async (_p: number, action: string, ids: string[]) => ({
      results: ids.map((id) => ({
        id,
        ok: true as const,
        ...(action === 'accept'
          ? {
              annotation: {
                ...row(id, 3),
                status: 'published',
                content: { 'mmu:version': `v-${id}` },
              } as unknown as annotationApi.AnnotationRow,
            }
          : {}),
      })),
    });
    // The publish, then the undo.
    review.mockImplementationOnce(answer).mockImplementationOnce(answer);
    const onPublished = vi.fn();
    renderWithProviders(
      <BatchOutcome
        projectId={7}
        batchId={3}
        onReview={vi.fn()}
        onPublished={onPublished}
      />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Accept the 2 confident' }),
    );
    list.mockResolvedValue([]);
    fireEvent.click(
      within(await screen.findByTestId('publish-confirm')).getByRole('button', {
        name: 'Accept 2',
      }),
    );
    await screen.findByText('2 accepted');
    const toast = vi.mocked(showUndoToast);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0][0]).toBe('2 accepted');

    list.mockResolvedValue([row('a', 3, false, 'high'), row('c', 3)]);
    onPublished.mockClear();
    await toast.mock.calls[0][1]();
    expect(review).toHaveBeenLastCalledWith(7, 'unaccept', ['a', 'c'], {
      expectedVersions: { a: 'v-a', c: 'v-c' },
    });
    expect(onPublished).toHaveBeenCalled();
    // The card shows the drafts waiting again, without the stale result.
    expect(
      await screen.findByText(
        '2 drafts · Looks confident: 2 · Check carefully: 0',
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId('publish-result')).toBeNull();
  });
});

const plan = {
  type: 'publish_plan' as const,
  projectId: 7,
  batchId: 3,
  summary: 'Two are fine, one has a doubtful date.',
  publish: [
    { id: 'a', label: 'Text a' },
    { id: 'c', label: 'Text c' },
  ],
  keep: [{ id: 'b', label: 'Text b', reason: 'The date is unsure' }],
};

describe('publish plan card', () => {
  it('shows the plan and publishes after a confirmation', async () => {
    list.mockResolvedValue([row('a', 3), row('b', 3, true), row('c', 3)]);
    renderWithProviders(
      <PublishPlanCard plan={plan} showDrafts={() => true} />,
    );
    expect(screen.getByText(plan.summary)).toBeTruthy();
    expect(screen.getByText('The date is unsure')).toBeTruthy();
    expect(
      within(screen.getByTestId('plan-keep')).getByText('Text b'),
    ).toBeTruthy();

    fireEvent.click(await screen.findByRole('button', { name: 'Accept 2' }));
    expect(review).not.toHaveBeenCalled();
    fireEvent.click(
      within(await screen.findByTestId('publish-confirm')).getByRole('button', {
        name: 'Accept 2',
      }),
    );
    expect(await screen.findByText('2 accepted')).toBeTruthy();
    expect(reviewed('accept')).toEqual([['a', 'c']]);
    expect(showUndoToast).toHaveBeenCalledTimes(1);
  });

  it('replayed after the drafts were published, it publishes nothing', async () => {
    // The plan comes again (GET /runs/:id/events from 0): its drafts are
    // published already, only the kept one is still a draft.
    list.mockResolvedValue([row('b', 3, true)]);
    renderWithProviders(
      <PublishPlanCard plan={plan} showDrafts={() => true} />,
    );
    expect(await screen.findByTestId('plan-nothing-left')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Accept/ })).toBeNull();
    expect(review).not.toHaveBeenCalled();
  });

  it('only publishes the drafts still waiting', async () => {
    list.mockResolvedValue([row('c', 3), row('b', 3, true)]);
    renderWithProviders(
      <PublishPlanCard plan={plan} showDrafts={() => true} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Accept 1' }));
    fireEvent.click(
      within(await screen.findByTestId('publish-confirm')).getByRole('button', {
        name: 'Accept 1',
      }),
    );
    await screen.findByText('1 accepted');
    expect(reviewed('accept')).toEqual([['c']]);
  });
});

describe('review dialog', () => {
  const renderDialog = (props = {}) =>
    renderWithProviders(
      <DraftReviewDialog
        open
        onClose={vi.fn()}
        projectId={7}
        viewer={undefined}
        showDrafts={() => true}
        {...props}
      />,
    );

  it('opens on one batch', async () => {
    list.mockResolvedValue([row('a', 3), row('x', 4), row('b', 3, true)]);
    renderDialog({ initialBatchId: 3 });
    await waitFor(() =>
      expect(screen.getAllByTestId('review-item')).toHaveLength(2),
    );
    expect(screen.getAllByTestId('review-uncertain')).toHaveLength(1);
  });

  it('opens on the uncertain drafts of a batch', async () => {
    list.mockResolvedValue([row('a', 3), row('x', 4), row('b', 3, true)]);
    renderDialog({ initialBatchId: 3, initialUncertain: true });
    await waitFor(() =>
      expect(screen.getAllByTestId('review-item')).toHaveLength(1),
    );
    expect(screen.getByText('Text b')).toBeTruthy();
  });

  it('accepts all except the uncertain drafts, after a confirmation', async () => {
    list.mockResolvedValue([row('a', 3), row('b', 3, true), row('c', 3)]);
    renderDialog({ initialBatchId: 3 });
    fireEvent.click(await screen.findByTestId('accept-except-uncertain'));
    expect(accept).not.toHaveBeenCalled();
    expect(screen.getByText('Accept these 2 drafts?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    // One request with exactly the sure drafts, not the uncertain one.
    await waitFor(() =>
      expect(annotationApi.reviewActions).toHaveBeenCalledWith(
        7,
        'accept',
        ['a', 'c'],
        expect.anything(),
      ),
    );
    expect(annotationApi.acceptAnnotations).not.toHaveBeenCalled();
  });
});

describe('revised drafts', () => {
  it('pending draft cards take the content the server now has', () => {
    const items: Item[] = [
      {
        kind: 'draft',
        state: 'pending',
        draft: {
          type: 'draft',
          annotationId: 'a',
          annotationPageId: `${C1}/annotationPage`,
          canvasId: C1,
          batchId: 3,
          annotation: { body: 'old' },
          cropUrl: null,
        },
      },
    ];
    const next = withRefreshedDrafts(items, [
      { id: 'a', content: { body: 'fixed' } },
    ]);
    expect(next[0].kind === 'draft' && next[0].draft.annotation).toEqual({
      body: 'fixed',
    });
    expect(withRefreshedDrafts(next, [])).toBe(next);
    expect(REVISE_DRAFT_STEP).toBe('Fixing a draft');
  });
});
