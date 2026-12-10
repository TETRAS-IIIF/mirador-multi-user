/** Review actions offered by `POST /annotation/review-actions`. */
export type ReviewAction =
  'accept' | 'unaccept' | 'reject' | 'delete' | 'restore';

export const REVIEW_ACTIONS: ReviewAction[] = [
  'accept',
  'unaccept',
  'reject',
  'delete',
  'restore',
];

export type ReviewActionResult =
  | { id: string; ok: true; annotation?: any; rejected?: boolean }
  | { id: string; ok: false; status: number; message: string };
