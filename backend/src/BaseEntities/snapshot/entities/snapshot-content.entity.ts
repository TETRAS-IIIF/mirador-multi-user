import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn } from 'typeorm';
import { Snapshot } from './snapshot.entity';

/**
 * The heavy part of a published snapshot, kept out of the `snapshot` row so
 * that lists (the projects page loads `project.snapshots`) never pull it.
 * Only the public snapshot routes read this table.
 */
@Entity()
export class SnapshotContent {
  @PrimaryColumn()
  snapshotId: number;

  @OneToOne(() => Snapshot, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'snapshotId' })
  snapshot: Snapshot;

  /** Workspace JSON as text: sent as is, never parsed by the backend. */
  @Column({ type: 'longtext' })
  workspace: string;

  /** Size of `workspace` in bytes. */
  @Column({ type: 'int' })
  size: number;

  /** WebP thumbnail shown in Explore. */
  @Column({ type: 'mediumblob', nullable: true })
  thumbnail: Buffer | null;
}
