import { IsIn, Matches, ValidateIf } from 'class-validator';
import { PaidPlan } from '../../plans/plans';
import { PAID_PLANS } from '../billing.rules';

export class GrantPlanDto {
  /** Null: no plan given any more. */
  @ValidateIf((dto: GrantPlanDto) => dto.plan !== null)
  @IsIn(PAID_PLANS)
  plan!: PaidPlan | null;

  /** Last day, included (YYYY-MM-DD). */
  @ValidateIf((dto: GrantPlanDto) => dto.plan !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  until?: string | null;
}
