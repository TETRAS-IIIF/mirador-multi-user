import { Annotation, AnnotationStatus } from './entities/annotation.entity';

/** Prefix of the MMU-only fields added to annotations served to MMU clients. */
export const MMU_PREFIX = 'mmu:';

/**
 * Header the assistant stack sends on every call. It can only restrict what a
 * request may do (the token is the user's own), never grant more.
 */
export const ASSISTANT_CLIENT_HEADER = 'x-mmu-client';
export const ASSISTANT_CLIENT_VALUE = 'assistant';

export const isAssistantRequest = (request: any): boolean =>
  String(request?.headers?.[ASSISTANT_CLIENT_HEADER] ?? '').toLowerCase() ===
  ASSISTANT_CLIENT_VALUE;

/** Returns a shallow copy of a W3C annotation without its `mmu:` fields. */
export function stripMmuFields<T extends Record<string, any>>(content: T): T {
  if (!content || typeof content !== 'object') return content;
  const copy: Record<string, any> = {};
  for (const [key, value] of Object.entries(content)) {
    if (!key.startsWith(MMU_PREFIX)) copy[key] = value;
  }
  return copy as T;
}

/** Version of an annotation row, sent back on update to detect concurrent edits. */
export const annotationVersion = (row: Annotation): string =>
  String(row.version ?? 0);

/**
 * The annotation as MMU clients see it. Every annotation carries its
 * `mmu:version`; drafts also carry `mmu:` fields so that Mirador and the
 * annotation editor can tell them apart.
 */
export function toClientAnnotation(row: Annotation): Record<string, any> {
  const content = {
    ...stripMmuFields(row.content ?? {}),
    id: row.annotationId,
    'mmu:version': annotationVersion(row),
  };
  if (row.status !== AnnotationStatus.DRAFT) return content;
  return {
    ...content,
    'mmu:status': row.status,
    'mmu:origin': row.origin,
    'mmu:batchId': row.batchId ?? null,
    'mmu:model': row.model ?? null,
  };
}

/**
 * Adds the W3C `created` date (from the row) when the annotation has none.
 * Annotations saved by the assistant or by other IIIF editors carry no date
 * of their own; the annotation editor's `creationDate` is kept as is.
 */
export function withCreatedDate(
  content: Record<string, any>,
  row: Annotation,
): Record<string, any> {
  if (content.created || !row.createdAt) return content;
  return { ...content, created: new Date(row.createdAt).toISOString() };
}

/** IIIF AnnotationPage rebuilt from rows, in insertion order. */
export function buildAnnotationPage(
  annotationPageId: string,
  rows: Annotation[],
  { forExport = false }: { forExport?: boolean } = {},
) {
  const sorted = [...rows].sort((a, b) => a.id - b.id);
  return {
    id: annotationPageId,
    type: 'AnnotationPage',
    items: sorted.map((row) =>
      withCreatedDate(
        forExport
          ? { ...stripMmuFields(row.content ?? {}), id: row.annotationId }
          : toClientAnnotation(row),
        row,
      ),
    ),
  };
}

/** Items of a stored page JSON, tolerant of the shapes found in old rows. */
export function pageItems(content: any): any[] {
  if (!content) return [];
  if (Array.isArray(content)) return content;
  return Array.isArray(content.items) ? content.items : [];
}

/** A W3C agent as written in annotation content. */
export interface ProvenanceAgent {
  type: 'Person';
  name: string;
}

/**
 * W3C provenance written when a person accepts a draft (on the server, so no
 * client can forget it):
 * - `generator` and `creator` already in the content (the assistant writes
 *   them) are kept. Older drafts without them get `generator` from the
 *   row's model (AI only) and `creator` = the person who accepted it, as a
 *   plain user name (MAE shows `creator` as a string).
 * - `modified` (W3C) is the time of the accept.
 * - The reviewer goes into `reviewedBy` and `lastReviewed`, the schema.org
 *   terms for "who checked this content, and when": the W3C model has no
 *   reviewer, and `mmu:` keys are stripped from stored content.
 * - `lastEditor` (read by MAE) is the reviewer, as before.
 */
export function withAcceptProvenance(
  content: Record<string, any>,
  model: string | null,
  userName: string | undefined,
  at: Date,
  ai = true,
): Record<string, any> {
  const next = { ...content };
  if (ai && model && !next.generator) {
    next.generator = { type: 'Software', name: model };
  }
  const when = at.toISOString();
  next.modified = when;
  if (userName) {
    if (ai && !next.creator) next.creator = userName;
    next.lastEditor = userName;
    next.reviewedBy = { type: 'Person', name: userName } as ProvenanceAgent;
    next.lastReviewed = when;
  }
  return next;
}

/**
 * Undoes `withAcceptProvenance` when an accept is undone: the reviewer and
 * the accept time go away; `creator` and `generator` stay (they say who
 * made the draft).
 */
export function withoutAcceptProvenance(
  content: Record<string, any>,
): Record<string, any> {
  const next = { ...content };
  const reviewer = next.reviewedBy?.name;
  if (next.lastReviewed && next.modified === next.lastReviewed) {
    delete next.modified;
  }
  if (reviewer && next.lastEditor === reviewer) delete next.lastEditor;
  delete next.reviewedBy;
  delete next.lastReviewed;
  return next;
}
