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
  RealtimeEventKind,
  RealtimeEventVisibility,
} from './entities/annotation-event.entity';
import {
  ANNOTATION_EVENT_CHANNEL,
  annotationEventInput,
  BATCH_EVENT_CHANNEL,
  batchEventInput,
  EVENT_CONTRACT_VERSION,
  eventChannel,
  serveEvent,
  visibilityOf,
} from './realtime.contract';

const row = (over: Partial<Annotation> = {}): Annotation =>
  ({
    id: 5,
    annotationId: 'https://example.org/anno/1',
    projectId: 42,
    annotationPageId: 'https://example.org/canvas/1/annotationPage',
    content: { id: 'https://example.org/anno/1', type: 'Annotation' },
    status: AnnotationStatus.PUBLISHED,
    origin: AnnotationOrigin.HUMAN,
    batchId: null,
    model: null,
    version: 3,
    ...over,
  }) as Annotation;

const batch = (over: Partial<AnnotationBatch> = {}): AnnotationBatch =>
  ({
    id: 7,
    projectId: 42,
    status: AnnotationBatchStatus.RUNNING,
    ...over,
  }) as AnnotationBatch;

const by = { id: 10, name: 'alice' };

describe('realtime event contract', () => {
  describe('visibilityOf', () => {
    it('keeps published annotations readable by every reader', () => {
      expect(visibilityOf(AnnotationStatus.PUBLISHED)).toBe(
        RealtimeEventVisibility.ALL,
      );
    });

    it('restricts drafts to writers', () => {
      expect(visibilityOf(AnnotationStatus.DRAFT)).toBe(
        RealtimeEventVisibility.WRITERS,
      );
    });
  });

  describe('annotationEventInput', () => {
    it('carries the contract version and the row fields', () => {
      const input = annotationEventInput(row(), 'created', by, {
        id: 'https://example.org/anno/1',
      });
      expect(input.kind).toBe(RealtimeEventKind.ANNOTATION);
      expect(input.visibility).toBe(RealtimeEventVisibility.ALL);
      expect(input.projectId).toBe(42);
      expect(input.annotationId).toBe('https://example.org/anno/1');
      expect(input.action).toBe('created');
      expect(input.payload).toMatchObject({
        v: EVENT_CONTRACT_VERSION,
        kind: RealtimeEventKind.ANNOTATION,
        projectId: 42,
        annotationPageId: 'https://example.org/canvas/1/annotationPage',
        annotationId: 'https://example.org/anno/1',
        action: 'created',
        version: '3',
        origin: AnnotationOrigin.HUMAN,
        batchId: null,
        model: null,
        by,
        content: { id: 'https://example.org/anno/1' },
      });
    });

    it('marks draft events writers-only', () => {
      const input = annotationEventInput(
        row({ status: AnnotationStatus.DRAFT, origin: AnnotationOrigin.AI }),
        'created',
        by,
        {},
      );
      expect(input.visibility).toBe(RealtimeEventVisibility.WRITERS);
    });

    it('omits the content on a deletion tombstone', () => {
      const input = annotationEventInput(row(), 'deleted', by);
      expect(input.payload).not.toHaveProperty('content');
      expect(input.action).toBe('deleted');
    });

    it('keeps the batch id and model of an assistant draft', () => {
      const input = annotationEventInput(
        row({
          status: AnnotationStatus.DRAFT,
          origin: AnnotationOrigin.AI,
          batchId: 7,
          model: 'claude-opus-5-5',
        }),
        'created',
        by,
        {},
      );
      expect(input.payload).toMatchObject({
        origin: AnnotationOrigin.AI,
        batchId: 7,
        model: 'claude-opus-5-5',
      });
      expect(input.batchId).toBe(7);
    });
  });

  describe('batchEventInput', () => {
    it('is always writers-only and carries the status and counts', () => {
      const input = batchEventInput(
        batch({ status: AnnotationBatchStatus.DONE }),
        'status-changed',
        by,
        { draft: 2, published: 1, editedByHuman: 0 },
      );
      expect(input.kind).toBe(RealtimeEventKind.BATCH);
      expect(input.visibility).toBe(RealtimeEventVisibility.WRITERS);
      expect(input.annotationId).toBeNull();
      expect(input.batchId).toBe(7);
      expect(input.payload).toMatchObject({
        v: EVENT_CONTRACT_VERSION,
        kind: RealtimeEventKind.BATCH,
        projectId: 42,
        batchId: 7,
        action: 'status-changed',
        status: AnnotationBatchStatus.DONE,
        counts: { draft: 2, published: 1, editedByHuman: 0 },
        by,
      });
    });

    it('omits the counts when none are given', () => {
      const input = batchEventInput(batch(), 'created', by);
      expect(input.payload).not.toHaveProperty('counts');
    });
  });

  describe('eventChannel', () => {
    it('maps the kind to its socket channel', () => {
      expect(eventChannel(RealtimeEventKind.ANNOTATION)).toBe(
        ANNOTATION_EVENT_CHANNEL,
      );
      expect(eventChannel(RealtimeEventKind.BATCH)).toBe(BATCH_EVENT_CHANNEL);
    });
  });

  describe('serveEvent', () => {
    it('adds the log id and date to the stored payload', () => {
      const createdAt = new Date('2026-01-02T03:04:05Z');
      const served = serveEvent({
        id: 99,
        createdAt,
        payload: { v: 1, action: 'created' },
      });
      expect(served).toEqual({
        id: 99,
        createdAt,
        v: 1,
        action: 'created',
      });
    });

    it('serves a null payload as just the id and date', () => {
      const createdAt = new Date('2026-01-02T03:04:05Z');
      expect(serveEvent({ id: 1, createdAt, payload: null })).toEqual({
        id: 1,
        createdAt,
      });
    });
  });
});
