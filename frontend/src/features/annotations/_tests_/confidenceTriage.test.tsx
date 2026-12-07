import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactElement } from 'react';

vi.mock('../../mirador/api/annotationApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../mirador/api/annotationApi')>()),
  reviewActions: vi.fn(),
  updateAnnotation: vi.fn(),
}));
vi.mock('react-hot-toast', () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  });
  return { default: toast };
});

import toast from 'react-hot-toast';
import * as api from '../../mirador/api/annotationApi';
import { renderWithProviders } from '../../../test/test-utils';
import { ReviewQueue } from '../components/ReviewQueue';
import type { ReviewItem } from '../hooks/useReviewQueue';
import { byConfidence, confidenceOf } from '../confidence';
import {
  EMPTY_FILTERS,
  toSearchParams,
  toTableAnnotation,
} from '../hooks/useAnnotationSearch';

const CANVAS = 'https://example.org/canvas/1';

const item = (id: string, confidence?: string, note?: string): ReviewItem => ({
  projectId: 7,
  id,
  canvasId: CANVAS,
  fromAssistant: true,
  content: {
    id,
    type: 'Annotation',
    motivation: 'commenting',
    ...(confidence ? { confidence } : {}),
    body: [
      { type: 'TextualBody', purpose: 'describing', value: `Text ${id}.` },
      ...(note
        ? [{ type: 'TextualBody', purpose: 'assessing', value: note }]
        : []),
    ],
    target: `${CANVAS}#xywh=0,0,10,10`,
  },
});

/** As the assistant wrote them: confident ones mixed with the others. */
const ITEMS = [
  item('h1', 'high'),
  item('u1'),
  item('m1', 'medium', 'Uncertain: date unclear'),
  item('l1', 'low', 'Uncertain: name hard to read'),
  item('h2', 'high'),
];

const renderQueue = (items = ITEMS, onChanged = vi.fn()) =>
  renderWithProviders(
    <ReviewQueue
      items={items}
      title="Drafts"
      layout="list"
      onLayoutChange={() => undefined}
      resolvePreview={async () => null}
      onChanged={onChanged}
    />,
  );

const shownIds = () =>
  screen
    .getAllByTestId('review-item')
    .map((el) => el.textContent?.match(/Text (\w+)\./)?.[1]);

describe('confidence helpers', () => {
  it('reads the confidence, null when absent or unknown', () => {
    expect(confidenceOf({ confidence: 'low' })).toBe('low');
    expect(confidenceOf({ confidence: 'sure' })).toBeNull();
    expect(confidenceOf({})).toBeNull();
  });

  it('orders low, medium, not rated, then high, keeping order within', () => {
    expect(byConfidence(ITEMS).map((i) => i.id)).toEqual([
      'l1',
      'm1',
      'u1',
      'h1',
      'h2',
    ]);
  });

  it('sends the filter and keeps the row confidence', () => {
    const params = toSearchParams(
      { ...EMPTY_FILTERS, confidence: 'check' },
      { column: 'confidence', direction: 'asc' },
      0,
      50,
    );
    expect(params).toMatchObject({
      confidence: ['low', 'medium'],
      sort: 'confidence',
    });
    expect(api.searchQueryString(params)).toContain(
      'confidence=low&confidence=medium',
    );
    expect(
      toSearchParams(
        { ...EMPTY_FILTERS, confidence: 'unrated' },
        { column: 'date', direction: 'desc' },
        0,
        50,
      ).confidence,
    ).toEqual(['unknown']);
    const row = toTableAnnotation({
      id: 'a',
      projectId: 7,
      confidence: 'high',
      content: {},
    } as unknown as api.AnnotationSearchRow);
    expect(row.mmu?.confidence).toBe('high');
  });
});

describe('review queue: "Check carefully" first', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.reviewActions).mockImplementation(
      async (_projectId, _action, ids) => ({
        results: ids.map((id) => ({
          id,
          ok: true as const,
          annotation: { id, content: {} } as unknown as api.AnnotationRow,
        })),
      }),
    );
  });
  afterEach(() => vi.clearAllMocks());

  it('shows low, then medium, then not rated, then confident drafts', () => {
    renderQueue();
    expect(shownIds()).toEqual(['l1', 'm1', 'u1', 'h1', 'h2']);
  });

  it('labels them in plain words, with the reason, and nothing when not rated', async () => {
    renderQueue();
    const [low, medium, unrated, high] = screen.getAllByTestId('review-item');
    expect(within(low).getByTestId('review-uncertain').textContent).toBe(
      'Check carefully',
    );
    expect(within(medium).getByTestId('review-uncertain')).toBeTruthy();
    expect(within(high).getByTestId('review-confident').textContent).toBe(
      'Looks confident',
    );
    expect(within(high).queryByTestId('review-uncertain')).toBeNull();
    expect(within(unrated).queryByTestId('review-uncertain')).toBeNull();
    expect(within(unrated).queryByTestId('review-confident')).toBeNull();
    // The reason is in the tooltip.
    fireEvent.mouseOver(within(low).getByTestId('review-uncertain'));
    expect(await screen.findByText('name hard to read')).toBeTruthy();
    // No raw score anywhere.
    expect(screen.getByTestId('review-queue').textContent).not.toMatch(
      /\b(low|medium|high)\b/,
    );
  });

  it('accepts only the confident drafts, after a confirm, and can undo', async () => {
    const onChanged = vi.fn();
    renderQueue(ITEMS, onChanged);
    const button = screen.getByTestId('accept-confident');
    expect(button.textContent).toBe('Accept all confident (2)');
    fireEvent.click(button);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('2 drafts');
    expect(api.reviewActions).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByTestId('accept-confident-confirm'));

    await waitFor(() =>
      expect(api.reviewActions).toHaveBeenCalledWith(
        7,
        'accept',
        ['h1', 'h2'],
        {},
      ),
    );
    expect(api.reviewActions).toHaveBeenCalledTimes(1);
    // The others stay in the queue.
    await waitFor(() => expect(shownIds()).toEqual(['l1', 'm1', 'u1']));

    // The undo toast sets them back to drafts.
    const [[renderToast]] = vi.mocked(toast).mock.calls as unknown as [
      [(shown: { id: string }) => ReactElement],
    ];
    const { container } = render(renderToast({ id: 'toast' }));
    fireEvent.click(within(container).getByRole('button'));
    await waitFor(() =>
      expect(api.reviewActions).toHaveBeenLastCalledWith(
        7,
        'unaccept',
        ['h1', 'h2'],
        expect.anything(),
      ),
    );
  });

  it('offers no "accept all confident" when none is rated high', () => {
    renderQueue([item('l1', 'low'), item('u1')]);
    expect(screen.queryByTestId('accept-confident')).toBeNull();
  });
});
