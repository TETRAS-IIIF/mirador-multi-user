import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Project } from '../../BaseEntities/project/entities/project.entity';
import { AnnotationOrigin } from '../../BaseEntities/annotation/entities/annotation.entity';

/** What the event is about. */
export enum RealtimeEventKind {
  ANNOTATION = 'annotation',
  BATCH = 'batch',
}

/**
 * Who may receive the event. Mirrors the REST read rules: an annotation
 * event is `all` when the annotation is published at event time (every
 * reader may see it), `writers` while it is a draft; batch events are always
 * `writers` (readers must not even learn drafts or runs exist).
 */
export enum RealtimeEventVisibility {
  ALL = 'all',
  WRITERS = 'writers',
}

/**
 * Append-only log of the realtime events (see docs/realtime-events.md).
 *
 * One row per annotation or batch change, written in the same transaction as
 * the data change whenever the caller has one. Deletes leave a tombstone
 * row: the annotation itself may be gone (hard delete) or hidden (soft
 * delete), the log keeps the trace. The log serves the catch-up endpoint now
 * and the activity feed / audit later; rows are never updated, and only
 * deleted with their project. No annotation content is stored.
 *
 * `payload` holds the event contract object (version `v` included) exactly
 * as clients receive it, minus the `id` and `createdAt` added on top when
 * serving. The columns duplicate the fields the queries filter on.
 */
@Entity()
@Index('IDX_annotation_event_project_id', ['projectId', 'id'])
export class AnnotationEvent {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  projectId: number;

  /** Deleting the project deletes its log. */
  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'projectId',
    foreignKeyConstraintName: 'FK_annotation_event_project',
  })
  project?: Project;

  @Column({ length: 16 })
  kind: RealtimeEventKind;

  @Column({ length: 8, default: RealtimeEventVisibility.ALL })
  visibility: RealtimeEventVisibility;

  @Column({ length: 512, nullable: true })
  annotationPageId: string | null;

  /** IIIF/W3C id of the annotation; null for batch events. */
  @Column({ length: 512, nullable: true })
  annotationId: string | null;

  @Column({ nullable: true })
  batchId: number | null;

  /** `created` | `updated` | `deleted` | `accepted`, or a batch action. */
  @Column({ length: 32 })
  action: string;

  @Column({ length: 8 })
  origin: AnnotationOrigin;

  /** Who made the change (the user behind the token, assistant included). */
  @Column()
  byId: number;

  @Column({ type: 'varchar', length: 300, nullable: true })
  byName: string | null;

  /** The contract payload served to clients, without `id`/`createdAt`. */
  @Column({ type: 'json', nullable: true })
  payload: Record<string, any> | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;
}
