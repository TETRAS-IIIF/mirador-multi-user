import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Project } from '../../project/entities/project.entity';

/** Why a person rejected an assistant draft. */
export enum RejectionReason {
  WRONG_REGION = 'wrong_region',
  WRONG_TEXT = 'wrong_text',
  WRONG_TAGS = 'wrong_tags',
  NOT_USEFUL = 'not_useful',
  DUPLICATE = 'duplicate',
  OTHER = 'other',
}

/**
 * One row per assistant draft a person rejected: what was wrong, for quality
 * figures per model and run. The draft itself is soft-deleted (kept until
 * purged, see `ANNOTATION_TRASH_DAYS`); restoring it deletes this row.
 */
@Entity()
@Index('IDX_annotation_rejection_project', ['projectId'])
@Index('IDX_annotation_rejection_model', ['model'])
export class AnnotationRejection {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  projectId: number;

  /** Deleting the project deletes the row. */
  @ManyToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'projectId',
    foreignKeyConstraintName: 'FK_annotation_rejection_project',
  })
  project?: Project;

  /** W3C id of the rejected draft. */
  @Column({ length: 512 })
  annotationId: string;

  @Column({ nullable: true })
  batchId: number | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  model: string | null;

  /** Kind of the run (describe, tag...), when the draft came from one. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  kind: string | null;

  /** Null when the person gave no reason. */
  @Column({ type: 'enum', enum: RejectionReason, nullable: true })
  reason: RejectionReason | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  comment: string | null;

  @Column()
  rejectedById: number;

  @CreateDateColumn()
  createdAt: Date;
}
