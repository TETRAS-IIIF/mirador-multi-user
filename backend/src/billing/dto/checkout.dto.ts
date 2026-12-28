import { IsIn } from 'class-validator';
import { PaidPlan } from '../../plans/plans';
import { PAID_PLANS } from '../billing.rules';
import { CURRENCIES, Currency, Interval, INTERVALS } from '../stripe-catalog';

export class CheckoutDto {
  @IsIn(PAID_PLANS)
  plan!: PaidPlan;

  @IsIn(INTERVALS)
  interval!: Interval;

  @IsIn(CURRENCIES)
  currency!: Currency;
}
