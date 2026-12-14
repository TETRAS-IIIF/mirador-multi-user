import storage from '../../../utils/storage.ts';

/** One annotation as returned by the per-annotation routes. */
export type AnnotationRow = {
  id: string;
  rowId: number;
  projectId: number;
  annotationPageId: string;
  status: 'draft' | 'published';
  origin: 'human' | 'ai';
  batchId: number | null;
  model: string | null;
  editedByHuman: boolean;
  content: Record<string, unknown>;
};

export type AnnotationFilter = {
  projectId: number;
  annotationPageId?: string;
  status?: 'draft' | 'published';
  origin?: 'human' | 'ai';
  batchId?: number;
};

export class AnnotationApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const base = () => `${import.meta.env.VITE_BACKEND_URL}/annotation`;

const query = (
  filter: AnnotationFilter,
  extra: Record<string, string> = {},
) => {
  const params = new URLSearchParams(extra);
  Object.entries(filter).forEach(([key, value]) => {
    if (value !== undefined && value !== null) params.set(key, String(value));
  });
  return params.toString();
};

const call = async <T>(url: string, init: RequestInit = {}): Promise<T> => {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${storage.getToken()}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new AnnotationApiError(
      response.status,
      `${init.method ?? 'GET'} ${url} failed (${response.status}) ${detail}`,
    );
  }
  return response.json();
};

const one = (projectId: number, annotationId: string) =>
  `${base()}/${projectId}/${encodeURIComponent(annotationId)}`;

export const createAnnotation = (dto: {
  projectId: number;
  annotationPageId: string;
  content: Record<string, unknown>;
}) =>
  call<AnnotationRow>(base(), { method: 'POST', body: JSON.stringify(dto) });

export const updateAnnotation = (
  projectId: number,
  annotationId: string,
  dto: {
    content?: Record<string, unknown>;
    status?: 'draft' | 'published';
    /** The `mmu:version` loaded: 409 if someone else saved since. */
    expectedVersion?: string;
  },
) =>
  call<AnnotationRow>(one(projectId, annotationId), {
    method: 'PATCH',
    body: JSON.stringify(dto),
  });

export const REJECTION_REASONS = [
  'wrong_region',
  'wrong_text',
  'wrong_tags',
  'not_useful',
  'duplicate',
  'other',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

/**
 * Deletes one annotation. For an assistant draft it is a rejection: the
 * reason and comment, if any, are recorded. The annotation can be restored
 * (`reviewActions('restore', …)`) until it is purged.
 */
export const deleteAnnotation = (
  projectId: number,
  annotationId: string,
  rejection: { reason?: RejectionReason; comment?: string } = {},
) => {
  const params = new URLSearchParams();
  if (rejection.reason) params.set('reason', rejection.reason);
  if (rejection.comment?.trim())
    params.set('comment', rejection.comment.trim());
  const qs = params.toString();
  return call<{ deleted: number; rejected?: boolean }>(
    `${one(projectId, annotationId)}${qs ? `?${qs}` : ''}`,
    { method: 'DELETE' },
  );
};

export const acceptAnnotation = (projectId: number, annotationId: string) =>
  call<AnnotationRow>(`${one(projectId, annotationId)}/accept`, {
    method: 'POST',
  });

export const acceptAnnotations = (filter: AnnotationFilter) =>
  call<{ accepted: number }>(`${base()}/accept?${query(filter)}`, {
    method: 'POST',
  });

export const deleteAnnotations = (filter: AnnotationFilter) =>
  call<{ deleted: number }>(`${base()}?${query(filter)}`, { method: 'DELETE' });

export type ReviewAction =
  'accept' | 'unaccept' | 'reject' | 'delete' | 'restore';

export type ReviewActionResult =
  | {
      id: string;
      ok: true;
      /** accept, unaccept, restore: the annotation as it is now. */
      annotation?: AnnotationRow;
      rejected?: boolean;
    }
  | { id: string; ok: false; status: number; message: string };

/** Most ids the backend takes in one review-actions request. */
export const MAX_REVIEW_ACTION_IDS = 500;

/**
 * One review action on many annotations of a project, in one request. Each
 * id succeeds or fails on its own; results come back in the order of `ids`.
 */
export const reviewActions = (
  projectId: number,
  action: ReviewAction,
  ids: string[],
  options: {
    reason?: RejectionReason;
    comment?: string;
    /** unaccept: `mmu:version` per id, as returned by the accept. */
    expectedVersions?: Record<string, string>;
  } = {},
) =>
  call<{ results: ReviewActionResult[] }>(`${base()}/review-actions`, {
    method: 'POST',
    body: JSON.stringify({
      projectId,
      action,
      ids,
      ...(options.reason ? { reason: options.reason } : {}),
      ...(options.comment?.trim() ? { comment: options.comment.trim() } : {}),
      ...(options.expectedVersions
        ? { expectedVersions: options.expectedVersions }
        : {}),
    }),
  });

/** One annotation of a project (readers too). */
export const getAnnotation = (projectId: number, annotationId: string) =>
  call<AnnotationRow>(one(projectId, annotationId));

export const countAnnotations = (filter: AnnotationFilter) =>
  call<{ count: number }>(`${base()}/count?${query(filter)}`);

/**
 * A version token per annotation page (pages without annotations are left
 * out): it changes whenever the page served by `/annotation-page` changes.
 * `drafts` counts drafts too (ignored for readers).
 */
export const getPageVersions = (
  projectId: number,
  annotationPageIds: string[],
  drafts = false,
) => {
  const params = new URLSearchParams({ projectId: String(projectId) });
  annotationPageIds.forEach((id) => params.append('annotationPageId', id));
  if (drafts) params.set('drafts', 'true');
  return call<Record<string, string>>(`${base()}/page-versions?${params}`);
};

/** Annotations of a project matching the filter, oldest first. */
export const listAnnotations = (filter: AnnotationFilter) =>
  call<AnnotationRow[]>(`${base()}?${query(filter)}`);

/** An assistant run (or other job) that wrote drafts. */
export type AnnotationBatch = {
  id: number;
  projectId: number;
  kind: string;
  /** Chat title or job name; null: none (older batches). */
  title: string | null;
  model: string;
  instructions: string | null;
  status: string;
  createdAt: string;
};

/** Batches of a project, newest first. */
export const listBatches = (projectId: number) =>
  call<AnnotationBatch[]>(
    `${import.meta.env.VITE_BACKEND_URL}/annotation-batch?projectId=${projectId}`,
  );

// ─── Annotations page: search across the user's projects ──────────────────

/** `confidence`: "Check carefully" first (low, medium, not rated, high). */
export type AnnotationSortKey =
  'date' | 'updated' | 'creator' | 'project' | 'status' | 'confidence';

/** The assistant's confidence, or `unknown` for drafts it did not rate. */
export type ConfidenceFilter = 'low' | 'medium' | 'high' | 'unknown';

export type AnnotationSearchParams = {
  projectIds?: number[];
  status?: 'draft' | 'published';
  origin?: 'human' | 'ai';
  batchIds?: number[];
  models?: string[];
  creators?: string[];
  tags?: string[];
  canvases?: string[];
  q?: string;
  uncertain?: boolean;
  /** Only annotations that cite web pages. */
  hasSources?: boolean;
  confidence?: ConfidenceFilter[];
  editedByHuman?: boolean;
  /** ISO dates, inclusive. */
  dateFrom?: string;
  dateTo?: string;
  sort?: AnnotationSortKey;
  order?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
};

export type AnnotationSearchRow = AnnotationRow & {
  uncertain: boolean;
  /** It cites web pages (`linking` bodies); absent from older backends. */
  hasSources?: boolean;
  /** How sure the assistant was; null: not rated. */
  confidence?: 'low' | 'medium' | 'high' | null;
  /** A person changed this AI annotation: its original is kept. */
  hasOriginal?: boolean;
  createdById: number | null;
  acceptedById: number | null;
  /** Name of the person who accepted the draft, when they did (ISO). */
  acceptedBy?: string | null;
  acceptedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AnnotationSearchResult = {
  items: AnnotationSearchRow[];
  total: number;
  page: number;
  pageSize: number;
};

export type AnnotationFacets = {
  creators: string[];
  tags: string[];
  canvases: string[];
  models: string[];
  batches: {
    id: number;
    projectId: number;
    kind: string;
    title: string | null;
    model: string;
    status: string;
    createdAt: string;
  }[];
  drafts: number;
  uncertainDrafts: number;
  /** Drafts rated low or medium ("Check carefully"). */
  checkCarefullyDrafts?: number;
  /** Drafts rated high ("Looks confident"). */
  confidentDrafts?: number;
};

const LIST_PARAMS: [keyof AnnotationSearchParams, string][] = [
  ['projectIds', 'projectId'],
  ['batchIds', 'batchId'],
  ['models', 'model'],
  ['creators', 'creator'],
  ['tags', 'tag'],
  ['canvases', 'canvas'],
  ['confidence', 'confidence'],
];

/** Query string of a search; lists are repeated (`?tag=a&tag=b`). */
export const searchQueryString = (params: AnnotationSearchParams) => {
  const search = new URLSearchParams();
  for (const [key, name] of LIST_PARAMS) {
    ((params[key] as (string | number)[] | undefined) ?? []).forEach((v) =>
      search.append(name, String(v)),
    );
  }
  const scalars: (keyof AnnotationSearchParams)[] = [
    'status',
    'origin',
    'q',
    'dateFrom',
    'dateTo',
    'sort',
    'order',
    'page',
    'pageSize',
  ];
  for (const key of scalars) {
    const value = params[key];
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  if (params.uncertain) search.set('uncertain', 'true');
  if (params.hasSources) search.set('hasSources', 'true');
  if (params.editedByHuman) search.set('editedByHuman', 'true');
  return search.toString();
};

/** One page of annotations; drafts only where the user can write. */
export const searchAnnotations = (params: AnnotationSearchParams) =>
  call<AnnotationSearchResult>(`${base()}/search?${searchQueryString(params)}`);

/** Values offered by the annotations page filters. */
export const getAnnotationFacets = () =>
  call<AnnotationFacets>(`${base()}/search/facets`);

/** The assistant's version of an annotation a person changed, and now. */
export const getAnnotationOriginal = (
  projectId: number,
  annotationId: string,
) =>
  call<{
    original: Record<string, unknown> | null;
    current: Record<string, unknown>;
  }>(`${one(projectId, annotationId)}/original`);

/** An assistant run with what became of its drafts. */
export type AssistantRun = AnnotationBatch & {
  createdById: number;
  scope: unknown;
  proposedCount: number;
  inputTokens: number;
  outputTokens: number;
  updatedAt: string;
  counts: {
    draft: number;
    published: number;
    editedByHuman: number;
    rejected: number;
  };
};

const batchBase = () => `${import.meta.env.VITE_BACKEND_URL}/annotation-batch`;

/** Runs of every project where the user can write, newest first. */
export const listMyRuns = () => call<AssistantRun[]>(`${batchBase()}/mine`);

/** Renames a run; an empty title clears it. */
export const renameBatch = (id: number, title: string) =>
  call<AnnotationBatch>(`${batchBase()}/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  });

/** Publishes every draft still waiting in a run. */
export const acceptRun = (id: number) =>
  call<{ accepted: number }>(`${batchBase()}/${id}/accept`, { method: 'POST' });

/**
 * Deletes what a run wrote. Annotations a person edited are kept unless
 * `force`; `dryRun` only counts.
 */
export const revertRun = (
  id: number,
  { force = false, dryRun = false }: { force?: boolean; dryRun?: boolean } = {},
) =>
  call<{ deleted: number; wouldDelete?: number; keptHumanEdited: number }>(
    `${batchBase()}/${id}/revert?force=${force}&dryRun=${dryRun}`,
    { method: 'POST' },
  );

/** Quality of the assistant per model, on the projects where the user can write. */
export type ModelReviewStats = {
  model: string | null;
  accepted: number;
  edited: number;
  waiting: number;
  rejected: number;
  /** Rejections by reason; `none` when no reason was given. */
  reasons: Record<string, number>;
};

export const getReviewStats = () =>
  call<ModelReviewStats[]>(`${base()}/review-stats`);
