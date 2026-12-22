import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import {
  AnnotationEvent,
  RealtimeEventVisibility,
} from './entities/annotation-event.entity';
import {
  NewRealtimeEvent,
  REALTIME_EVENT_SINK,
  RealtimeEventSink,
  serveEvent,
} from './realtime.contract';

/** Catch-up answers are capped at this many events. */
export const CATCHUP_PAGE_SIZE = 500;

/**
 * The append-only event log (see docs/realtime-events.md).
 *
 * Writers (AnnotationService) call `record` inside their own transaction so
 * the log row commits or rolls back with the data change, then `broadcast`
 * once the transaction is over, so clients never see an event for a change
 * that was rolled back. `findAfter` serves the catch-up endpoint.
 */
@Injectable()
export class RealtimeEventService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(AnnotationEvent)
    private readonly events: Repository<AnnotationEvent>,
    @Inject(REALTIME_EVENT_SINK)
    private readonly sink: RealtimeEventSink,
  ) {}

  /** Writes the log row inside the caller's transaction. */
  async record(
    m: EntityManager,
    input: NewRealtimeEvent,
  ): Promise<AnnotationEvent> {
    return m.save(
      m.create(AnnotationEvent, {
        projectId: input.projectId,
        kind: input.kind,
        visibility: input.visibility,
        annotationPageId: input.annotationPageId,
        annotationId: input.annotationId,
        batchId: input.batchId,
        action: input.action,
        origin: input.origin,
        byId: input.by.id,
        byName: input.by.name ?? null,
        payload: input.payload,
      }),
    );
  }

  /** Writes the log row in its own transaction (no caller transaction). */
  async recordStandalone(input: NewRealtimeEvent): Promise<AnnotationEvent> {
    return this.dataSource.transaction((m) => this.record(m, input));
  }

  /**
   * Sends logged events to the connected clients, after the data transaction
   * committed. Each connection only gets what its rights allow.
   */
  broadcast(rows: AnnotationEvent[]): void {
    for (const row of rows) {
      if (row) this.sink.broadcastEvent(row);
    }
  }

  /**
   * Log entries of a project after `since`, ordered by id. Readers (no write
   * rights) only get `all` events: draft and batch events stay invisible to
   * them here exactly as on the socket.
   */
  async findAfter(
    projectId: number,
    since: number,
    includeWritersOnly: boolean,
    limit = CATCHUP_PAGE_SIZE,
  ): Promise<{ rows: AnnotationEvent[]; next: number | null }> {
    const qb = this.events
      .createQueryBuilder('e')
      .where('e.projectId = :projectId', { projectId })
      .andWhere('e.id > :since', { since })
      .orderBy('e.id', 'ASC')
      .take(limit + 1);
    if (!includeWritersOnly) {
      qb.andWhere('e.visibility = :visibility', {
        visibility: RealtimeEventVisibility.ALL,
      });
    }
    const found = await qb.getMany();
    const hasMore = found.length > limit;
    const rows = hasMore ? found.slice(0, limit) : found;
    return {
      rows,
      next: hasMore && rows.length > 0 ? rows[rows.length - 1].id : null,
    };
  }

  /** The contract shape of one log row, as catch-up serves it. */
  serialize(row: AnnotationEvent): Record<string, any> {
    return serveEvent(row);
  }
}
