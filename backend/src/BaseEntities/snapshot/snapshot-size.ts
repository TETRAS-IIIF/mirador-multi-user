import { PayloadTooLargeException } from '@nestjs/common';

/**
 * Largest snapshot workspace stored in the database, in MB (`SNAPSHOT_MAX_SIZE_MB`).
 *
 * The workspace is sent to MariaDB in one statement, which must fit in the
 * server's `max_allowed_packet` (16 MB by default): the limit stays below it,
 * so that a large snapshot is refused with a clear message instead of failing
 * in the middle of the insert. Raise both together.
 */
export const SNAPSHOT_MAX_SIZE_DEFAULT_MB = 15;

const MB = 1024 * 1024;

type Env = Record<string, string | undefined>;

/** The limit in bytes; any value that isn't a positive number gives the default. */
export function snapshotMaxBytes(env: Env = process.env): number {
  const mb = Number(env.SNAPSHOT_MAX_SIZE_MB);
  return Math.floor(
    (Number.isFinite(mb) && mb > 0 ? mb : SNAPSHOT_MAX_SIZE_DEFAULT_MB) * MB,
  );
}

const inMb = (bytes: number) => (bytes / MB).toFixed(1);

/** 413 for a workspace over the limit, with both sizes in the message. */
export function snapshotTooLarge(size: number, max: number) {
  return new PayloadTooLargeException(
    `This snapshot is too large to publish: ${inMb(size)} MB, above the ${inMb(max)} MB limit of this instance. Remove windows or annotations from the project, or ask the administrator to raise SNAPSHOT_MAX_SIZE_MB.`,
  );
}
