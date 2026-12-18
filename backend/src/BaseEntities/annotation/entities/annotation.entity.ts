import {
  BeforeInsert,
  BeforeUpdate,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import { Project } from '../../project/entities/project.entity';
import { AnnotationBatch } from './annotation-batch.entity';
import {
  CONFIDENCE_LEVELS,
  type Confidence,
  deriveSearchFields,
} from '../annotation-search.utils';

export enum AnnotationStatus {
  DRAFT = 'draft',
  PUBLISHED = 'published',
}

export enum AnnotationOrigin {
  HUMAN = 'human',
  AI = 'ai',
}

/**
 * One row per W3C annotation. `annotation_page.content` is rebuilt from these
 * rows (published only) after each change, so the page JSON stays available
 * to snapshots, exports and older code.
 *
 * Deleting or rejecting an annotation sets `deletedAt` (soft delete): the row
 * is left out of every read (TypeORM adds `deletedAt IS NULL`), can be
 * restored, and is purged after `ANNOTATION_TRASH_DAYS` days.
 */
@Entity()
@Unique(['projectId', 'annotationId'])
@Index(['projectId', 'annotationPageId'])
@Index(['projectId', 'status'])
@Index('IDX_annotation_project_annotated_at', ['projectId', 'annotatedAt'])
@Index('IDX_annotation_deleted_at', ['deletedAt'])
export class Annotation {
  @PrimaryGeneratedColumn()
  id: number;

  /** IIIF/W3C id of the annotation (`content.id`). Unique within a project. */
  @Column({ length: 512 })
  annotationId: string;

  @Column()
  projectId: number;

  /** Deleting the project deletes the row. */
  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'projectId',
    foreignKeyConstraintName: 'FK_annotation_project',
  })
  project?: Project;

  /** Id of the canvas annotation page, e.g. `<canvasId>/annotationPage`. */
  @Column({ length: 512 })
  annotationPageId: string;

  /** The W3C annotation, without `mmu:` fields. */
  @Column({ type: 'json' })
  content: any;

  @Column({
    type: 'enum',
    enum: AnnotationStatus,
    default: AnnotationStatus.PUBLISHED,
  })
  status: AnnotationStatus;

  @Column({
    type: 'enum',
    enum: AnnotationOrigin,
    default: AnnotationOrigin.HUMAN,
  })
  origin: AnnotationOrigin;

  @Column({ nullable: true })
  batchId: number | null;

  @ManyToOne(() => AnnotationBatch, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'batchId' })
  batch?: AnnotationBatch;

  @Column({ nullable: true })
  createdById: number | null;

  @Column({ nullable: true })
  acceptedById: number | null;

  /** Name of the person who accepted the draft, when they did. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  acceptedByName: string | null;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  acceptedAt: Date | null;

  /**
   * Incremented on every save. Served as `mmu:version`; an update sent with an
   * older `expectedVersion` is refused (someone else saved meanwhile).
   */
  @VersionColumn({ default: 1 })
  version: number;

  /** True once a person has edited an AI annotation: revert keeps it. */
  @Column({ default: false })
  editedByHuman: boolean;

  /**
   * The assistant's version, kept the first time a person changes an AI
   * annotation, so reviewers can see what was corrected.
   */
  @Column({ type: 'json', nullable: true })
  originalContent: any | null;

  /** Model id for AI annotations, e.g. `claude-opus-5-5`. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  model: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  /** Set when deleted or rejected; null while the annotation is live. */
  @DeleteDateColumn({ type: 'datetime', precision: 6, nullable: true })
  deletedAt: Date | null;

  /** Who deleted or rejected it; null while live. */
  @Column({ type: 'int', nullable: true })
  deletedById: number | null;

  // ─── Derived from `content`, for search on the annotations page ──────────

  /** Plain text of the bodies, tags, creator and motivation. */
  @Column({ type: 'text', nullable: true, select: false })
  searchText: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  creatorName: string | null;

  /** Values of the `tagging` bodies. */
  @Column({ type: 'json', nullable: true })
  tags: string[] | null;

  /** The assistant flagged it (`assessing` body). */
  @Column({ default: false })
  uncertain: boolean;

  /** It cites web pages (`linking` bodies with an http(s) `id`). */
  @Column({ default: false })
  hasSources: boolean;

  /**
   * How sure the assistant was (`confidence` in the content): the review
   * queue shows "Check carefully" (low, medium) first. Null: not rated.
   */
  @Column({ type: 'enum', enum: CONFIDENCE_LEVELS, nullable: true })
  confidence: Confidence | null;

  /** `creationDate` or `created` of the content; null when it has none. */
  @Column({ type: 'datetime', nullable: true })
  annotatedAt: Date | null;

  /** Version of the derivation; older rows are refreshed at startup. */
  @Column({ default: 0, select: false })
  searchFieldsVersion: number;

  @BeforeInsert()
  @BeforeUpdate()
  refreshSearchFields() {
    if (this.content === undefined) return;
    Object.assign(this, deriveSearchFields(this.content));
  }
}
