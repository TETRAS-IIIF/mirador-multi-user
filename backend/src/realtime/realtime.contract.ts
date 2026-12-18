import {
  Annotation,
  AnnotationOrigin,
  AnnotationStatus,
} from '../BaseEntities/annotation/entities/annotation.entity';
import {
  AnnotationBatch,
  AnnotationBatchStatus,
} from '../BaseEntities/annotation/entities/annotation-batch.entity';
import {
  AnnotationEvent,
  RealtimeEventKind,
  RealtimeEventVisibility,
} from './entities/annotation-event.entity';

/**
 * Realtime event contract, version 1 (see docs/realtime-events.md).
 *
 * Every event — on the socket and in the catch-up answers — carries `v`.
 * Changes are ADDITIVE only: new fields may appear, existing ones keep their
 * meaning, and consumers must ignore fields they do not know. The socket
 * channel (`annotation-event` / `batch-event`) and the `kind` field say which
 * shape an event has.
 */
export const EVENT_CONTRACT_VERSION = 1;

/** Socket channels the events are emitted on. */
export const ANNOTATION_EVENT_CHANNEL = 'annotation-event';
export const BATCH_EVENT_CHANNEL = 'batch-event';

/**
 * Injection token of the event sink (the socket gateway). The event service
 * depends on this token rather than on the gateway class: importing the
 * gateway here would close a circular import (gateway → project rights →
 * annotation page service → annotation service → event service).
 */
export const REALTIME_EVENT_SINK = 'REALTIME_EVENT_SINK';

/** What the event service needs from the gateway: emit one logged event. */
export interface RealtimeEventSink {
  broadcastEvent(row: AnnotationEvent): void;
}

export type AnnotationEventAction =
  'created' | 'updated' | 'deleted' | 'accepted';

export type BatchEventAction =
  'created' | 'status-changed' | 'accepted' | 'reverted';

/** Who made the change: the user behind the token, assistant runs included. */
export interface EventBy {
  id: number;
  name: string | null;
}

export interface BatchEventCounts {
  draft: number;
  published: number;
  editedByHuman: number;
}

/** Annotation event, as served on `annotation-event` and in catch-up. */
export interface AnnotationEventPayload {
  v: number;
  kind: RealtimeEventKind.ANNOTATION;
  projectId: number;
  annotationPageId: string;
  annotationId: string;
  action: AnnotationEventAction;
  /** The annotation's `mmu:version` at event time. */
  version: string;
  origin: AnnotationOrigin;
  batchId: number | null;
  model: string | null;
  by: EventBy;
  /**
   * The full row as the REST routes return it. Present on `created`,
   * `updated` and `accepted`; omitted on `deleted` (tombstone).
   */
  content?: Record<string, any>;
}

/** Batch (assistant run) event, as served on `batch-event` and in catch-up. */
export interface BatchEventPayload {
  v: number;
  kind: RealtimeEventKind.BATCH;
  projectId: number;
  batchId: number;
  action: BatchEventAction;
  status: AnnotationBatchStatus;
  counts?: BatchEventCounts;
  by: EventBy;
}

export type RealtimeEventPayload = AnnotationEventPayload | BatchEventPayload;

/** What `record` receives: the event before it gets its id and date. */
export type NewRealtimeEvent = {
  projectId: number;
  kind: RealtimeEventKind;
  visibility: RealtimeEventVisibility;
  annotationPageId: string | null;
  annotationId: string | null;
  batchId: number | null;
  action: string;
  origin: AnnotationOrigin;
  by: EventBy;
  payload: RealtimeEventPayload;
};

/**
 * Drafts and batch events are writers-only; a published annotation is
 * readable by every project reader, so its events are too. This mirrors the
 * REST read rules (readers never see drafts, whatever their origin).
 */
export function visibilityOf(
  status: AnnotationStatus,
): RealtimeEventVisibility {
  return status === AnnotationStatus.DRAFT
    ? RealtimeEventVisibility.WRITERS
    : RealtimeEventVisibility.ALL;
}

/**
 * Builds an annotation event from the row in its state at event time (for
 * `deleted`: before the delete). `content` is the row as the REST routes
 * return it; omit it for tombstones.
 */
export function annotationEventInput(
  row: Annotation,
  action: AnnotationEventAction,
  by: EventBy,
  content?: Record<string, any>,
): NewRealtimeEvent {
  const payload: AnnotationEventPayload = {
    v: EVENT_CONTRACT_VERSION,
    kind: RealtimeEventKind.ANNOTATION,
    projectId: row.projectId,
    annotationPageId: row.annotationPageId,
    annotationId: row.annotationId,
    action,
    version: String(row.version ?? 0),
    origin: row.origin,
    batchId: row.batchId ?? null,
    model: row.model ?? null,
    by,
    ...(content !== undefined ? { content } : {}),
  };
  return {
    projectId: row.projectId,
    kind: RealtimeEventKind.ANNOTATION,
    visibility: visibilityOf(row.status),
    annotationPageId: row.annotationPageId,
    annotationId: row.annotationId,
    batchId: row.batchId ?? null,
    action,
    origin: row.origin,
    by,
    payload,
  };
}

/** Builds a batch (assistant run) event. Always writers-only. */
export function batchEventInput(
  batch: AnnotationBatch,
  action: BatchEventAction,
  by: EventBy,
  counts?: BatchEventCounts,
): NewRealtimeEvent {
  const payload: BatchEventPayload = {
    v: EVENT_CONTRACT_VERSION,
    kind: RealtimeEventKind.BATCH,
    projectId: batch.projectId,
    batchId: batch.id,
    action,
    status: batch.status,
    ...(counts !== undefined ? { counts } : {}),
    by,
  };
  return {
    projectId: batch.projectId,
    kind: RealtimeEventKind.BATCH,
    visibility: RealtimeEventVisibility.WRITERS,
    annotationPageId: null,
    annotationId: null,
    batchId: batch.id,
    action,
    origin: AnnotationOrigin.AI,
    by,
    payload,
  };
}

/** The socket channel an event is emitted on. */
export function eventChannel(kind: RealtimeEventKind): string {
  return kind === RealtimeEventKind.BATCH
    ? BATCH_EVENT_CHANNEL
    : ANNOTATION_EVENT_CHANNEL;
}

/**
 * The event as clients receive it: the stored contract payload plus the log
 * id (the catch-up cursor) and the date.
 */
export function serveEvent(row: {
  id: number;
  createdAt: Date;
  payload: Record<string, any> | null;
}): Record<string, any> {
  return { id: row.id, createdAt: row.createdAt, ...(row.payload ?? {}) };
}
