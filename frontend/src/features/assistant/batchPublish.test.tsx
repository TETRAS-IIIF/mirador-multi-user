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

import * as annotationApi from '../mirador/api/annotationApi.ts';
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

const row = (id: string, batchId: number, uncertain = false) => ({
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

beforeEach(() => {
  vi.clearAllMocks();
});

describe('batch summary', () => {
  it('splits drafts into sure and uncertain', () => {
    const s = summarizeDrafts([row('a', 3), row('b', 3, true), row('c', 3)]);
    expect(s.sure.map((d) => d.id)).toEqual(['a', 'c']);
    expect(s.uncertain.map((d) => d.id)).toEqual(['b']);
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
      await screen.findByText('3 drafts: 2 sure, 1 uncertain'),
    ).toBeTruthy();
    expect(list).toHaveBeenCalledWith({
      projectId: 7,
      status: 'draft',
      batchId: 3,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Publish the 2 sure' }));
    // Nothing is published before the confirmation.
    const dialog = await screen.findByTestId('publish-confirm');
    expect(accept).not.toHaveBeenCalled();
    expect(within(dialog).getByText('Publish these 2 drafts?')).toBeTruthy();

    list.mockResolvedValue([row('b', 3, true)]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Publish 2' }));
    expect(await screen.findByText('2 published')).toBeTruthy();
    // The uncertain draft is left alone.
    expect(accept.mock.calls.map((c) => c[1]).sort()).toEqual(['a', 'c']);
    expect(onPublished).toHaveBeenCalled();
    expect(
      await screen.findByText('1 draft: 0 sure, 1 uncertain'),
    ).toBeTruthy();
  });

  it('publishes nothing when the confirmation is cancelled', async () => {
    list.mockResolvedValue([row('a', 3)]);
    renderWithProviders(
      <BatchOutcome projectId={7} batchId={3} onReview={vi.fn()} />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Publish the 1 sure' }),
    );
    fireEvent.click(
      within(await screen.findByTestId('publish-confirm')).getByRole('button', {
        name: 'Cancel',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByTestId('publish-confirm')).toBeNull(),
    );
    expect(accept).not.toHaveBeenCalled();
  });

  it('reports failures and offers to review the uncertain ones', async () => {
    list.mockResolvedValue([row('a', 3), row('c', 3), row('b', 3, true)]);
    accept.mockRejectedValueOnce(new Error('409'));
    const onReview = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderWithProviders(
      <BatchOutcome projectId={7} batchId={3} onReview={onReview} />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Review the 1 uncertain' }),
    );
    expect(onReview).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole('button', { name: 'Publish the 2 sure' }));
    fireEvent.click(
      within(await screen.findByTestId('publish-confirm')).getByRole('button', {
        name: 'Publish 2',
      }),
    );
    expect((await screen.findByTestId('publish-result')).textContent).toBe(
      '1 published · 1 failed',
    );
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

    fireEvent.click(await screen.findByRole('button', { name: 'Publish 2' }));
    expect(accept).not.toHaveBeenCalled();
    fireEvent.click(
      within(await screen.findByTestId('publish-confirm')).getByRole('button', {
        name: 'Publish 2',
      }),
    );
    expect(await screen.findByText('2 published')).toBeTruthy();
    expect(accept.mock.calls.map((c) => c[1]).sort()).toEqual(['a', 'c']);
  });

  it('replayed after the drafts were published, it publishes nothing', async () => {
    // The plan comes again (GET /runs/:id/events from 0): its drafts are
    // published already, only the kept one is still a draft.
    list.mockResolvedValue([row('b', 3, true)]);
    renderWithProviders(
      <PublishPlanCard plan={plan} showDrafts={() => true} />,
    );
    expect(await screen.findByTestId('plan-nothing-left')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Publish/ })).toBeNull();
    expect(accept).not.toHaveBeenCalled();
  });

  it('only publishes the drafts still waiting', async () => {
    list.mockResolvedValue([row('c', 3), row('b', 3, true)]);
    renderWithProviders(
      <PublishPlanCard plan={plan} showDrafts={() => true} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Publish 1' }));
    fireEvent.click(
      within(await screen.findByTestId('publish-confirm')).getByRole('button', {
        name: 'Publish 1',
      }),
    );
    await screen.findByText('1 published');
    expect(accept.mock.calls).toEqual([[7, 'c']]);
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
