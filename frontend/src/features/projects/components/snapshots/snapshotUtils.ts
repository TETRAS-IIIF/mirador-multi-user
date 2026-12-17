import toast from 'react-hot-toast';
import { Snapshot } from '../../types/types.ts';

/** The filter of the snapshot list shows above this many snapshots. */
export const FILTER_FROM = 5;
/** Snapshots per page: pagination shows above it. */
export const PAGE_SIZE = 10;

/** Public link of a snapshot, as shared links have always been written. */
export const snapshotUrl = (hash: string) => {
  const baseUrl =
    window.location.origin + window.location.pathname.split('/app')[0];
  return `${baseUrl}/mirador/${hash}/workspace.json`;
};

/** HTML to embed a snapshot in another website. */
export const embedCode = (url: string) =>
  `<iframe src="${url}" width="100%" height="600px" style="border:none;" title="Project Snapshot"></iframe>`;

export type SnapshotStatus = 'linkOnly' | 'listed' | 'takenDown';

/**
 * What the owner should know first about a snapshot: taken down by an admin
 * (the link answers 404), listed in Explore, or shared by its link only.
 * A snapshot an admin unlisted, or listed while Explore is off, is only
 * reachable by its link.
 */
export const snapshotStatus = (
  snapshot: Pick<Snapshot, 'listed' | 'moderation'>,
  exploreEnabled: boolean,
): SnapshotStatus => {
  if (snapshot.moderation === 'taken_down') return 'takenDown';
  if (
    exploreEnabled &&
    snapshot.listed &&
    (snapshot.moderation ?? 'ok') === 'ok'
  ) {
    return 'listed';
  }
  return 'linkOnly';
};

/** When the snapshot was taken (its content never changes after). */
export const snapshotDate = (snapshot: Snapshot) =>
  snapshot.created_at ?? snapshot.updated_at;

/** Newest first; the id breaks ties (and orders snapshots without dates). */
export const newestFirst = (snapshots: Snapshot[]) =>
  [...snapshots].sort((a, b) => {
    const diff =
      new Date(snapshotDate(b) ?? 0).getTime() -
      new Date(snapshotDate(a) ?? 0).getTime();
    return diff || b.id - a.id;
  });

/** Copies `text` and says so; says when the browser refused. */
export const copyText = async (
  text: string,
  success: string,
  failure: string,
) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(success);
  } catch {
    toast.error(failure);
  }
};
