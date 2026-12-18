import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Project } from '../../project/entities/project.entity';

export enum AnnotationBatchStatus {
  RUNNING = 'running',
  DONE = 'done',
  CANCELLED = 'cancelled',
  REVERTED = 'reverted',
}

/** One row per assistant job that writes annotations (a chat turn or a bulk run). */
@Entity()
@Index(['projectId'])
export class AnnotationBatch {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  projectId: number;

  /** Deleting the project deletes the row. */
  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'projectId',
    foreignKeyConstraintName: 'FK_annotation_batch_project',
  })
  project?: Project;

  @Column()
  createdById: number;

  /** transcribe | tag | describe | translate | chat | ... */
  @Column({ length: 32 })
  kind: string;

  /** Name shown to people (chat title, job name); null shows a kind label. */
  @Column({ type: 'varchar', length: 200, nullable: true, default: null })
  title: string | null;

  /** What the job covers: manifest, canvas list, region... */
  @Column({ type: 'json', nullable: true })
  scope: any;

  @Column({ length: 100 })
  model: string;

  /** Snapshot of the prompt / project instructions used. */
  @Column({ type: 'text', nullable: true })
  instructions: string | null;

  @Column({
    type: 'enum',
    enum: AnnotationBatchStatus,
    default: AnnotationBatchStatus.RUNNING,
  })
  status: AnnotationBatchStatus;

  /** Number of drafts written by the job (never decremented). */
  @Column({ default: 0 })
  proposedCount: number;

  @Column({ default: 0 })
  inputTokens: number;

  @Column({ default: 0 })
  outputTokens: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
