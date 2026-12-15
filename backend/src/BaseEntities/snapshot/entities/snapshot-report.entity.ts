import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Snapshot } from './snapshot.entity';

export enum SnapshotReportReason {
  COPYRIGHT = 'copyright',
  INAPPROPRIATE = 'inappropriate',
  OTHER = 'other',
}

/** A visitor's report on a published snapshot, reviewed by admins. */
@Entity()
@Index(['resolvedAt', 'createdAt'])
export class SnapshotReport {
  @PrimaryGeneratedColumn()
  id: number;

  @Index()
  @Column()
  snapshotId: number;

  @ManyToOne(() => Snapshot, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'snapshotId' })
  snapshot: Snapshot;

  @Column({ type: 'enum', enum: SnapshotReportReason })
  reason: SnapshotReportReason;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  /** Truncated IP of the reporter, as in login history. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  network: string | null;

  @CreateDateColumn({ type: 'datetime', precision: 6 })
  createdAt: Date;

  /** Set when an admin has handled the report. */
  @Column({ type: 'datetime', precision: 6, nullable: true })
  resolvedAt: Date | null;
}
