import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../mirador/api/annotationApi', () => ({
  MAX_REVIEW_ACTION_IDS: 2,
  reviewActions: vi.fn(),
  updateAnnotation: vi.fn(async () => ({})),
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
import type { TFunction } from 'i18next';
import * as api from '../../mirador/api/annotationApi';
import {
  applyReviewAction,
  reviewWithUndo,
  undoAction,
  undoContentChanges,
  undoReviewAction,
} from '../reviewUndo';

const t = ((key: string) => key) as unknown as TFunction;

describe('review actions with undo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.reviewActions).mockImplementation(
      async (_projectId, _action, ids) => ({
        results: ids.map((id) =>
          id === 'gone'
            ? { id, ok: false as const, status: 404, message: 'not found' }
            : {
                id,
                ok: true as const,
                annotation: {
                  id,
                  content: { 'mmu:version': `v-${id}` },
                } as unknown as api.AnnotationRow,
              },
        ),
      }),
    );
  });

  it('sends one request per project and per chunk, and splits the results', async () => {
    const outcome = await applyReviewAction('accept', [
      { projectId: 1, id: 'a' },
      { projectId: 2, id: 'b' },
      { projectId: 1, id: 'c' },
      { projectId: 1, id: 'gone' },
    ]);
    expect(vi.mocked(api.reviewActions).mock.calls).toEqual([
      [1, 'accept', ['a', 'c'], {}],
      [1, 'accept', ['gone'], {}],
      [2, 'accept', ['b'], {}],
    ]);
    expect(outcome.done.map((d) => [d.projectId, d.id])).toEqual([
      [1, 'a'],
      [1, 'c'],
      [2, 'b'],
    ]);
    expect(outcome.failed).toEqual([
      {
        projectId: 1,
        id: 'gone',
        ok: false,
        status: 404,
        message: 'not found',
      },
    ]);
  });

  it('counts a failed request as a failure of each of its ids', async () => {
    vi.mocked(api.reviewActions).mockRejectedValueOnce(
      Object.assign(new Error('down'), { status: 503 }),
    );
    const outcome = await applyReviewAction('delete', [
      { projectId: 1, id: 'a' },
    ]);
    expect(outcome.done).toEqual([]);
    expect(outcome.failed).toMatchObject([{ id: 'a', status: 503 }]);
  });

  it('undoes each action with its inverse', async () => {
    expect(undoAction('accept')).toBe('unaccept');
    expect(undoAction('reject')).toBe('restore');
    expect(undoAction('delete')).toBe('restore');
    await undoReviewAction('accept', {
      done: [
        {
          projectId: 1,
          id: 'a',
          annotation: {
            content: { 'mmu:version': '4' },
          } as unknown as api.AnnotationRow,
        },
      ],
      failed: [],
    });
    expect(api.reviewActions).toHaveBeenLastCalledWith(1, 'unaccept', ['a'], {
      expectedVersions: { a: '4' },
    });
  });

  it('shows a 10-second Undo toast for what worked, an error for the rest', async () => {
    const onChanged = vi.fn();
    await reviewWithUndo(
      'reject',
      [
        { projectId: 1, id: 'a' },
        { projectId: 1, id: 'gone' },
      ],
      { t, onChanged, reason: 'wrong_text' },
    );
    expect(api.reviewActions).toHaveBeenCalledWith(1, 'reject', ['a', 'gone'], {
      reason: 'wrong_text',
      comment: undefined,
    });
    expect(toast).toHaveBeenCalledWith(expect.any(Function), {
      duration: 10_000,
    });
    expect(toast.error).toHaveBeenCalledWith('annotations.review.rejectFailed');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('puts back the previous content of a tag change, with the version check', async () => {
    const result = await undoContentChanges([
      {
        projectId: 3,
        id: 'x',
        before: { id: 'x', body: [] },
        saved: {
          content: { 'mmu:version': '7' },
        } as unknown as api.AnnotationRow,
      },
    ]);
    expect(result).toEqual({ done: 1, failed: 0 });
    expect(api.updateAnnotation).toHaveBeenCalledWith(3, 'x', {
      content: { id: 'x', body: [] },
      expectedVersion: '7',
    });
  });
});
