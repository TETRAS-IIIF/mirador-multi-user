import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { IsNumber, IsString } from 'class-validator';
import { Project } from '../../project/entities/project.entity';
import { SnapshotModeration } from './snapshot-moderation.enum';

@Entity()
@Index(['listed', 'moderation', 'publishedAt'])
@Index(['title', 'description'], { fulltext: true })
export class Snapshot {
  @PrimaryGeneratedColumn()
  @IsNumber()
  id: number;

  @Column()
  @IsString()
  title: string;

  /** Looked up on every public read (GET /snapshots/:hash). */
  @Index()
  @Column()
  @IsString()
  hash: string;

  @Column()
  @IsNumber()
  creator: string;

  @CreateDateColumn({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP(6)',
  })
  created_at: Date;

  @UpdateDateColumn({
    type: 'timestamp',
    default: () => 'CURRENT_TIMESTAMP(6)',
    onUpdate: 'CURRENT_TIMESTAMP(6)',
  })
  updated_at: Date;

  // ─── Explore card (root_repo_claude#37). Copied from the project when
  // publishing, then edited on the snapshot: a snapshot is a frozen version.

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'json', nullable: true })
  tags: string[] | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  period: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  institution: string | null;

  /** Name shown publicly; defaults to `creator`. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  authorName: string | null;

  /** Licence or rights statement (usually a URL). */
  @Column({ type: 'varchar', length: 512, nullable: true })
  rights: string | null;

  /** The owner's opt-in to appear in Explore. */
  @Column({ default: false })
  listed: boolean;

  /** When the owner confirmed having the right to publish. */
  @Column({ type: 'timestamp', nullable: true })
  termsAcceptedAt: Date | null;

  /** When the snapshot was first listed in Explore. */
  @Column({ type: 'timestamp', nullable: true })
  publishedAt: Date | null;

  @Column({
    type: 'enum',
    enum: SnapshotModeration,
    default: SnapshotModeration.OK,
  })
  moderation: SnapshotModeration;

  @ManyToOne(() => Project, (project) => project.snapshots, {
    onDelete: 'CASCADE',
  })
  project: Project;
}
