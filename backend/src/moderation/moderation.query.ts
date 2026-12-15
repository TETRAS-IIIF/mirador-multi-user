import { BadRequestException } from '@nestjs/common';
import { SnapshotModeration } from '../BaseEntities/snapshot/entities/snapshot-moderation.enum';

export const MODERATION_MAX_PAGE_SIZE = 100;
export const MODERATION_DEFAULT_PAGE_SIZE = 25;
const MAX_SEARCH_LENGTH = 255;

export interface PageQuery {
  /** 1-based. */
  page: number;
  pageSize: number;
}

export interface ModerationSnapshotsQuery extends PageQuery {
  /** Title or hash contains this text; empty for all. */
  search: string;
  moderation: SnapshotModeration | 'all';
  listed: 'all' | 'yes' | 'no';
  /** Only snapshots with at least one open report. */
  reported: boolean;
}

export const REPORT_STATUSES = ['open', 'resolved', 'all'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export interface ModerationReportsQuery extends PageQuery {
  status: ReportStatus;
  /** Reports on this snapshot only. */
  snapshotId?: number;
}

type Raw = Record<string, unknown>;

/** A query parameter: absent, or a single string (never an array). */
const single = (raw: Raw, key: string): string | undefined => {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    throw new BadRequestException(`${key} must be given once`);
  }
  return value;
};

const positiveInt = (
  raw: Raw,
  key: string,
  fallback: number | undefined,
  max: number,
): number | undefined => {
  const value = single(raw, key);
  if (value === undefined || value === '') return fallback;
  if (!/^[1-9]\d{0,9}$/.test(value) || Number(value) > max) {
    throw new BadRequestException(`${key} must be an integer from 1 to ${max}`);
  }
  return Number(value);
};

const oneOf = <T extends string>(
  raw: Raw,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T => {
  const value = single(raw, key);
  if (value === undefined || value === '') return fallback;
  if (!(allowed as readonly string[]).includes(value)) {
    throw new BadRequestException(
      `${key} must be one of ${allowed.join(', ')}`,
    );
  }
  return value as T;
};

const pageOf = (raw: Raw): PageQuery => ({
  page: positiveInt(raw, 'page', 1, 1_000_000) as number,
  pageSize: positiveInt(
    raw,
    'pageSize',
    MODERATION_DEFAULT_PAGE_SIZE,
    MODERATION_MAX_PAGE_SIZE,
  ) as number,
});

export function parseModerationSnapshotsQuery(
  raw: Raw,
): ModerationSnapshotsQuery {
  const search = (single(raw, 'search') ?? '').trim();
  if (search.length > MAX_SEARCH_LENGTH) {
    throw new BadRequestException(
      `search must be at most ${MAX_SEARCH_LENGTH} characters`,
    );
  }
  return {
    ...pageOf(raw),
    search,
    moderation: oneOf<SnapshotModeration | 'all'>(
      raw,
      'moderation',
      ['all', ...Object.values(SnapshotModeration)],
      'all',
    ),
    listed: oneOf(raw, 'listed', ['all', 'yes', 'no'] as const, 'all'),
    reported:
      oneOf(raw, 'reported', ['true', 'false'] as const, 'false') === 'true',
  };
}

export function parseModerationReportsQuery(raw: Raw): ModerationReportsQuery {
  return {
    ...pageOf(raw),
    status: oneOf(raw, 'status', REPORT_STATUSES, 'open'),
    snapshotId: positiveInt(raw, 'snapshotId', undefined, 2_147_483_647),
  };
}
