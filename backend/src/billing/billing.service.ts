import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PaidPlan, Plan, PLAN_LIMITS, PlanLimits } from '../plans/plans';
import { PlansService } from '../plans/plans.service';
import { grantedPlan, isOpen } from './billing.rules';
import { Billing } from './entities/billing.entity';
import { PaymentsService } from './payments.service';
import { CATALOG } from './stripe-catalog';

export type PlanStatus = {
  /** Null: this instance has no plans. */
  plan: Plan | null;
  subscription: {
    plan: PaidPlan | null;
    /** Stripe's: active, past_due (payment failed, retried), unpaid... */
    status: string;
    renewsAt: Date | null;
    /** Cancelled, and running until then. */
    endsAt: Date | null;
  } | null;
  /** Given by an administrator. */
  granted: { plan: PaidPlan; until: Date } | null;
};

/** What the plan page shows. */
export type PlanPage = PlanStatus & {
  /** Whether plans can be bought here. */
  payments: boolean;
  limits: Record<Plan, PlanLimits>;
  prices: typeof CATALOG;
};

@Injectable()
export class BillingService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly plans: PlansService,
    private readonly payments: PaymentsService,
  ) {}

  async planPage(userId: number): Promise<PlanPage> {
    return {
      ...(await this.statusOf(userId)),
      payments: this.payments.isEnabled(),
      limits: PLAN_LIMITS,
      prices: CATALOG,
    };
  }

  async statusOf(userId: number): Promise<PlanStatus> {
    const [plan, row] = await Promise.all([
      this.plans.planOf(userId),
      this.db.getRepository(Billing).findOneBy({ userId }),
    ]);
    const given = grantedPlan(row);
    return {
      plan,
      subscription:
        row && isOpen(row.status)
          ? {
              plan: row.plan,
              status: row.status!,
              renewsAt: row.endsAt ? null : row.periodEnd,
              endsAt: row.endsAt,
            }
          : null,
      granted: given ? { plan: given, until: row!.grantedUntil! } : null,
    };
  }

  /** Gives a plan until a date, or takes it back with null. */
  async grant(
    userId: number,
    granted: { plan: PaidPlan; until: Date } | null,
  ): Promise<void> {
    await this.db.getRepository(Billing).upsert(
      {
        userId,
        grantedPlan: granted?.plan ?? null,
        grantedUntil: granted?.until ?? null,
      },
      ['userId'],
    );
  }
}
