import {
  Column,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  LINK_PROBLEMS,
  LinkProblem,
  LinkResource,
  LinkStatus,
} from '../link-check.types';

/**
 * Last known state of the link of one manifest or media (origin "link"),
 * or of a manifest created in MMU that uses a broken media. No foreign key
 * (it points at two tables): rows of deleted items are removed by the run.
 */
@Entity('link_check')
@Index(['resourceType', 'resourceId'], { unique: true })
export class LinkCheck {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'enum', enum: LinkResource })
  resourceType!: LinkResource;

  @Column()
  resourceId!: number;

  /** URL checked: a result is dropped when the item's URL changes. */
  @Column({ type: 'varchar', length: 2048 })
  url!: string;

  @Index()
  @Column({ type: 'enum', enum: LinkStatus })
  status!: LinkStatus;

  @Column({ type: 'enum', enum: LINK_PROBLEMS, nullable: true })
  problem!: LinkProblem | null;

  @Column({ type: 'smallint', nullable: true })
  httpStatus!: number | null;

  /** For admins only (may name internal hosts). */
  @Column({ type: 'varchar', length: 500, nullable: true })
  detail!: string | null;

  /** media_unavailable only. */
  @Column({ type: 'int', nullable: true })
  brokenMediaCount!: number | null;

  /** Daily runs failed in a row (manual checks don't add to it). */
  @Column({ type: 'int', default: 0 })
  consecutiveFailures!: number;

  @Column({ type: 'datetime', nullable: true })
  lastCheckedAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  lastOkAt!: Date | null;

  @Column({ type: 'datetime', nullable: true })
  brokenSince!: Date | null;

  /** When the owner was told it broke; reset when it works again. */
  @Column({ type: 'datetime', nullable: true })
  notifiedAt!: Date | null;

  @UpdateDateColumn({ type: 'datetime' })
  updatedAt!: Date;
}
