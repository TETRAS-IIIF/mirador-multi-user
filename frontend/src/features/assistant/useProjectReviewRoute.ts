import { useCallback, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  parseProjectReview,
  type ProjectReview,
  withProjectReview,
} from './reviewRoute.ts';

/**
 * The open project's review queue, read from and written to the address
 * (`?review=1&batch=…`). The setter is stable and reads the address when
 * called, so a callback kept for later (a job's end toast) still keeps the
 * values the address has by then.
 */
export function useProjectReviewRoute(projectId: number | undefined) {
  const location = useLocation();
  const navigate = useNavigate();
  const review = useMemo(
    () =>
      projectId !== undefined
        ? parseProjectReview(new URLSearchParams(location.search))
        : null,
    [projectId, location.search],
  );
  const locationRef = useRef(location);
  locationRef.current = location;
  const setReview = useCallback(
    (next: ProjectReview | null) => {
      const { pathname, search } = locationRef.current;
      const params = withProjectReview(
        new URLSearchParams(search),
        next,
      ).toString();
      navigate({ pathname, search: params ? `?${params}` : '' });
    },
    [navigate],
  );
  return [review, setReview] as const;
}
