import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { User } from '../../BaseEntities/users/entities/user.entity';
import type { PaidPlan } from '../../plans/plans';

const PAID_PLANS: PaidPlan[] = ['pro', 'max'];

/**
 * What gives a user a paid plan, one row per user at most (the user id is the
 * key). No row: Free.
 */
@Entity()
export class Billing {
  @PrimaryColumn({ type: 'int' })
  userId!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'userId',
    foreignKeyConstraintName: 'FK_billing_user',
  })
  user?: User;

  /** Created at the first purchase, then reused. */
  @Index('IDX_billing_stripe_customer_id', { unique: true })
  @Column({ type: 'varchar', length: 255, nullable: true })
  stripeCustomerId!: string | null;

  /** The subscription below is a copy of Stripe's, see PaymentsService.sync. */
  @Column({ type: 'varchar', length: 255, nullable: true })
  stripeSubscriptionId!: string | null;

  @Column({ type: 'enum', enum: PAID_PLANS, nullable: true })
  plan!: PaidPlan | null;

  /** Stripe's status of the subscription: active, past_due, canceled... */
  @Column({ type: 'varchar', length: 32, nullable: true })
  status!: string | null;

  /** End of the period paid for. */
  @Column({ type: 'datetime', nullable: true })
  periodEnd!: Date | null;

  /** Set when the subscription is cancelled but still runs until then. */
  @Column({ type: 'datetime', nullable: true })
  endsAt!: Date | null;

  /** Plan given by an administrator, whatever the subscription. */
  @Column({ type: 'enum', enum: PAID_PLANS, nullable: true })
  grantedPlan!: PaidPlan | null;

  @Column({ type: 'datetime', nullable: true })
  grantedUntil!: Date | null;
}
