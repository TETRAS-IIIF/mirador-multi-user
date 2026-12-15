/**
 * Admin decision on a published snapshot (spec: root_repo_claude#37).
 * - ok: served, and shown in Explore when the owner listed it;
 * - unlisted: removed from Explore, the link keeps working;
 * - taken_down: removed from Explore and the link answers 404.
 */
export enum SnapshotModeration {
  OK = 'ok',
  UNLISTED = 'unlisted',
  TAKEN_DOWN = 'taken_down',
}
