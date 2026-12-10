import { describe, expect, it } from 'vitest';
import {
  parseProjectReview,
  projectReviewUrl,
  reviewOfBatch,
  withProjectReview,
} from './reviewRoute.ts';

describe('project review queue in the URL', () => {
  it('opens only with review=1, and reads its filters', () => {
    expect(parseProjectReview(new URLSearchParams('batch=12'))).toBeNull();
    expect(
      parseProjectReview(
        new URLSearchParams(
          'review=1&batch=12&uncertain=1&tag=ship&reviewCanvas=c1&canvas=c2',
        ),
      ),
    ).toEqual({
      batch: '12',
      uncertainOnly: true,
      tag: 'ship',
      canvas: 'c1',
    });
    expect(parseProjectReview(new URLSearchParams('review=1&batch=x'))).toEqual(
      {},
    );
  });

  it('writes the queue and keeps the other values (the viewer canvas)', () => {
    const params = new URLSearchParams('canvas=c2&review=1&batch=3');
    expect(
      withProjectReview(params, {
        batch: '12',
        uncertainOnly: true,
      }).toString(),
    ).toBe('canvas=c2&review=1&batch=12&uncertain=1');
    expect(withProjectReview(params, null).toString()).toBe('canvas=c2');
  });

  it("builds a project's review URL, e.g. for a job's batch", () => {
    expect(projectReviewUrl(4, {})).toBe('/app/projects/4?review=1');
    expect(projectReviewUrl(4, reviewOfBatch({ batchId: 12 }))).toBe(
      '/app/projects/4?review=1&batch=12',
    );
    expect(reviewOfBatch({ batchId: 3, uncertain: true })).toEqual({
      batch: '3',
      uncertainOnly: true,
    });
  });
});
