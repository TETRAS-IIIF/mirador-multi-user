/** Kind of item whose link is checked. */
export enum LinkResource {
  MANIFEST = 'manifest',
  MEDIA = 'media',
}

/**
 * State of a link:
 * - ok: works (last check);
 * - suspect: failed once, may be temporary; shown to admins only, no mail;
 * - broken: failed LINK_CHECK_BROKEN_AFTER daily runs in a row, or a
 *   manifest created in MMU uses a broken media.
 */
export enum LinkStatus {
  OK = 'ok',
  SUSPECT = 'suspect',
  BROKEN = 'broken',
}

/** Why a link fails. */
export const LINK_PROBLEMS = [
  'unreachable',
  'http_error',
  'invalid',
  'cors_blocked',
  'mixed_content',
  'media_unavailable',
] as const;
export type LinkProblem = (typeof LINK_PROBLEMS)[number];

/** What users (not admins) see of a check: no internal details. */
export interface LinkCheckSummary {
  status: LinkStatus;
  problem: LinkProblem | null;
  httpStatus: number | null;
  lastCheckedAt: Date | null;
  brokenSince: Date | null;
  /** media_unavailable: how many media of the manifest are broken. */
  brokenMediaCount: number | null;
}
