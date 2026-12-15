import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import storage from '../../../utils/storage.ts';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** Admin decision on a published snapshot. */
export const SNAPSHOT_MODERATIONS = ['ok', 'unlisted', 'taken_down'] as const;
export type SnapshotModeration = (typeof SNAPSHOT_MODERATIONS)[number];

export const REPORT_REASONS = ['copyright', 'inappropriate', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_MESSAGE_MAX_LENGTH = 1000;

export interface ModerationSnapshot {
  id: number;
  title: string;
  hash: string;
  creator: string;
  authorName: string | null;
  listed: boolean;
  moderation: SnapshotModeration;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  projectId: number | null;
  projectTitle: string | null;
  size: number | null;
  openReports: number;
}

export interface ModerationReport {
  id: number;
  reason: ReportReason;
  message: string | null;
  network: string | null;
  createdAt: string;
  resolvedAt: string | null;
  snapshot: {
    id: number;
    title: string;
    hash: string;
    listed: boolean;
    moderation: SnapshotModeration;
  };
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ModerationSnapshotsParams {
  search: string;
  moderation: SnapshotModeration | 'all';
  listed: 'all' | 'yes' | 'no';
  reported: boolean;
  page: number;
  pageSize: number;
}

export interface ModerationReportsParams {
  status: 'open' | 'resolved' | 'all';
  page: number;
  pageSize: number;
}

export const MODERATION_QUERY_KEY = 'admin-moderation';

const backend = (path: string) => `${import.meta.env.VITE_BACKEND_URL}/${path}`;

const queryString = (params: Record<string, string | number | boolean>) =>
  new URLSearchParams(
    Object.entries(params)
      .filter(([, value]) => value !== '')
      .map(([key, value]) => [key, String(value)]),
  ).toString();

const adminFetch = async (path: string, init: RequestInit = {}) => {
  const response = await fetch(backend(path), {
    ...init,
    headers: {
      Authorization: `Bearer ${storage.getToken()}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (response.status === 401) {
    // Session over: back to the login page, as fetchBackendAPIConnected does.
    window.location.assign(`${window.location.origin}/disconnect`);
  }
  return response;
};

export const fetchModerationSnapshots = async (
  params: ModerationSnapshotsParams,
): Promise<Page<ModerationSnapshot>> => {
  const response = await adminFetch(
    `moderation/snapshots?${queryString({ ...params })}`,
  );
  throwIfNotOk(response, 'Snapshots list');
  return response.json();
};

export const fetchModerationReports = async (
  params: ModerationReportsParams,
): Promise<Page<ModerationReport>> => {
  const response = await adminFetch(
    `moderation/reports?${queryString({ ...params })}`,
  );
  throwIfNotOk(response, 'Reports list');
  return response.json();
};

export const setSnapshotModeration = async ({
  snapshotId,
  moderation,
  resolveReports = false,
}: {
  snapshotId: number;
  moderation: SnapshotModeration;
  resolveReports?: boolean;
}) => {
  const response = await adminFetch(`moderation/snapshots/${snapshotId}`, {
    method: 'PATCH',
    body: JSON.stringify({ moderation, resolveReports }),
  });
  throwIfNotOk(response, 'Moderation');
  return response.json();
};

export const resolveReport = async (reportId: number) => {
  const response = await adminFetch(`moderation/reports/${reportId}/resolve`, {
    method: 'POST',
  });
  throwIfNotOk(response, 'Resolve report');
  return response.json();
};

export const useModerationSnapshots = (params: ModerationSnapshotsParams) =>
  useQuery({
    queryKey: [MODERATION_QUERY_KEY, 'snapshots', params],
    queryFn: () => fetchModerationSnapshots(params),
    placeholderData: keepPreviousData,
  });

export const useModerationReports = (params: ModerationReportsParams) =>
  useQuery({
    queryKey: [MODERATION_QUERY_KEY, 'reports', params],
    queryFn: () => fetchModerationReports(params),
    placeholderData: keepPreviousData,
  });

/** Both lists change together: a decision can close reports. */
const useInvalidateModeration = () => {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({ queryKey: [MODERATION_QUERY_KEY] });
};

export const useSetSnapshotModeration = () => {
  const invalidate = useInvalidateModeration();
  return useMutation({
    mutationFn: setSnapshotModeration,
    onSettled: invalidate,
  });
};

export const useResolveReport = () => {
  const invalidate = useInvalidateModeration();
  return useMutation({ mutationFn: resolveReport, onSettled: invalidate });
};

/** What happened to a visitor's report. */
export type ReportOutcome = 'sent' | 'notFound' | 'tooMany' | 'failed';

/** Public, no login: reports a published snapshot to the admins. */
export const reportSnapshot = async (
  hash: string,
  reason: ReportReason,
  message: string,
): Promise<ReportOutcome> => {
  try {
    const response = await fetch(
      backend(`snapshots/${encodeURIComponent(hash)}/report`),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          message.trim() ? { reason, message: message.trim() } : { reason },
        ),
      },
    );
    if (response.ok) return 'sent';
    if (response.status === 404) return 'notFound';
    if (response.status === 429) return 'tooMany';
    return 'failed';
  } catch {
    return 'failed';
  }
};

/** The hash of the public page `/mirador/<hash>/workspace.json`, if any. */
export const snapshotHashFromPath = (pathname: string): string | null => {
  const match = /^\/mirador\/([A-Za-z0-9]{1,128})\/workspace\.json\/?$/.exec(
    pathname,
  );
  return match ? match[1] : null;
};
