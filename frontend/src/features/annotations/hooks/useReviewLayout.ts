import { useCallback, useState } from 'react';

/** Split: the focused item is shown beside the list; list: the list alone. */
export type ReviewLayout = 'split' | 'list';

const LAYOUT_KEY = 'mmu.reviewQueue.layout';

/** The layout chosen last, split by default. */
export function useReviewLayout() {
  const [layout, setLayout] = useState<ReviewLayout>(() => {
    try {
      return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'split';
    } catch {
      return 'split';
    }
  });
  const change = useCallback((value: ReviewLayout) => {
    setLayout(value);
    try {
      localStorage.setItem(LAYOUT_KEY, value);
    } catch {
      // Storage blocked: the choice lasts for this page only.
    }
  }, []);
  return [layout, change] as const;
}
