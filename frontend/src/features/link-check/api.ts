import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import storage from '../../utils/storage.ts';
import { throwIfNotOk } from '../../utils/errorMessage.ts';

/** State of a link (see the backend's link-check module). */
export const LINK_STATUSES = ['ok', 'suspect', 'broken'] as const;
export type LinkStatus = (typeof LINK_STATUSES)[number];

export const LINK_PROBLEMS = [
  'unreachable',
  'http_error',
  'invalid',
  'cors_blocked',
  'mixed_content',
  'media_unavailable',
] as const;
export type LinkProblem = (typeof LINK_PROBLEMS)[number];

export interface LinkCheckSummary {
  status: LinkStatus;
  problem: LinkProblem | null;
  httpStatus: number | null;
  lastCheckedAt: string | null;
  brokenSince: string | null;
  brokenMediaCount: number | null;
}

export interface LinkProblems {
  manifests: Record<number, LinkCheckSummary>;
  media: Record<number, LinkCheckSummary>;
}

export type LinkResource = 'manifest' | 'media';

export interface AdminLinkCheck extends LinkCheckSummary {
  id: number;
  resourceType: LinkResource;
  resourceId: number;
  url: string;
  detail: string | null;
  consecutiveFailures: number;
  lastOkAt: string | null;
  title: string | null;
  idCreator: number | null;
}

export interface AdminLinkChecks {
  items: AdminLinkCheck[];
  total: number;
  page: number;
  size: number;
  running: boolean;
}

const base = () => `${import.meta.env.VITE_BACKEND_URL}/link-check`;
const auth = () => ({ Authorization: `Bearer ${storage.getToken()}` });
const json = () => ({ ...auth(), 'Content-Type': 'application/json' });

export const getLinkProblems = async (): Promise<LinkProblems> => {
  const response = await fetch(`${base()}/problems`, { headers: auth() });
  return throwIfNotOk(response, 'Loading broken links').json();
};

export const checkLinkNow = async (
  resource: LinkResource,
  id: number,
): Promise<LinkCheckSummary> => {
  const response = await fetch(`${base()}/${resource}/${id}/check`, {
    method: 'POST',
    headers: auth(),
  });
  return throwIfNotOk(response, 'Checking the link').json();
};

/** The linked manifest at this URL, checked now; null if none is known. */
export const checkManifestUrl = async (
  url: string,
): Promise<
  (LinkCheckSummary & { manifestId: number; title: string }) | null
> => {
  const response = await fetch(`${base()}/manifest/check-url`, {
    method: 'POST',
    headers: json(),
    body: JSON.stringify({ url }),
  });
  if (response.status === 404) return null;
  return throwIfNotOk(response, 'Checking the manifest').json();
};

export const getLinkCheckPreferences = async (): Promise<{
  linkCheckMails: boolean;
}> => {
  const response = await fetch(`${base()}/preferences`, { headers: auth() });
  return throwIfNotOk(response, 'Loading your notification settings').json();
};

export const setLinkCheckPreferences = async (
  linkCheckMails: boolean,
): Promise<{ linkCheckMails: boolean }> => {
  const response = await fetch(`${base()}/preferences`, {
    method: 'PUT',
    headers: json(),
    body: JSON.stringify({ linkCheckMails }),
  });
  return throwIfNotOk(response, 'Saving your notification settings').json();
};

export const getAdminLinkChecks = async (query: {
  status?: string;
  page: number;
  size: number;
}): Promise<AdminLinkChecks> => {
  const params = new URLSearchParams({
    page: String(query.page),
    size: String(query.size),
    ...(query.status ? { status: query.status } : {}),
  });
  const response = await fetch(`${base()}/admin?${params}`, {
    headers: auth(),
  });
  return throwIfNotOk(response, 'Loading link checks').json();
};

export const runAdminLinkCheck = async (): Promise<{
  started: boolean;
  running: boolean;
}> => {
  const response = await fetch(`${base()}/admin/run`, {
    method: 'POST',
    headers: auth(),
  });
  return throwIfNotOk(response, 'Starting the link check').json();
};

export const LINK_PROBLEMS_KEY = ['link-problems'];

/** Broken links among the user's manifests and media, shared by every card. */
export const useLinkProblems = () =>
  useQuery({
    queryKey: LINK_PROBLEMS_KEY,
    queryFn: getLinkProblems,
    staleTime: 5 * 60_000,
    // A failure here must not disturb the lists: no badge then.
    retry: false,
  });

export const useCheckLinkNow = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ resource, id }: { resource: LinkResource; id: number }) =>
      checkLinkNow(resource, id),
    onSuccess: () => client.invalidateQueries({ queryKey: LINK_PROBLEMS_KEY }),
  });
};

export const useAdminLinkChecks = (query: {
  status?: string;
  page: number;
  size: number;
}) =>
  useQuery({
    queryKey: ['admin-link-checks', query],
    queryFn: () => getAdminLinkChecks(query),
    placeholderData: keepPreviousData,
  });
