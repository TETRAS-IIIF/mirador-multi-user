import {
  BadGatewayException,
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectDataSource } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import type Stripe from 'stripe';
import { DataSource, LessThan } from 'typeorm';
import type { User } from '../BaseEntities/users/entities/user.entity';
import { PaidPlan, plansEnabled } from '../plans/plans';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import { givesPlan, isOpen, isPaidPlan, PAID_PLANS } from './billing.rules';
import { Billing } from './entities/billing.entity';
import {
  Currency,
  Interval,
  lookupKey,
  MMU_LABEL,
  MMU_PORTAL,
  PLAN_LABEL,
  WEBHOOK_EVENTS,
} from './stripe-catalog';
import { STRIPE_CLIENT } from './stripe.client';

export type Purchase = {
  plan: PaidPlan;
  interval: Interval;
  currency: Currency;
};
export type Buyer = Pick<User, 'id' | 'mail'>;

/** The copy of a customer's subscription kept in the database. */
type Subscribed = Pick<
  Billing,
  'stripeSubscriptionId' | 'plan' | 'status' | 'periodEnd' | 'endsAt'
>;

const NOT_SUBSCRIBED: Subscribed = {
  stripeSubscriptionId: null,
  plan: null,
  status: null,
  periodEnd: null,
  endsAt: null,
};

const date = (seconds: number | null | undefined): Date | null =>
  seconds ? new Date(seconds * 1000) : null;

const idOf = (ref: string | { id: string } | null | undefined) =>
  typeof ref === 'string' ? ref : (ref?.id ?? null);

/** Unknown to Stripe: deleted, or from another Stripe account. */
const isMissing = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === 'resource_missing';

/** Everything that talks to Stripe. MMU never sees a card. */
@Injectable()
export class PaymentsService {
  private readonly logger = new CustomLogger();
  private portalId?: string;

  constructor(
    @Inject(STRIPE_CLIENT) private readonly stripe: Stripe | null,
    @InjectDataSource() private readonly db: DataSource,
  ) {}

  /** Whether plans can be bought here. */
  isEnabled(): boolean {
    return plansEnabled() && this.stripe !== null;
  }

  /**
   * URL of Stripe's payment page. A user who already has a subscription gets
   * the customer portal instead: they change it there, and never pay twice.
   */
  async checkout(user: Buyer, purchase: Purchase): Promise<string> {
    const stripe = this.client();
    return this.asking(async () => {
      const customer = await this.customerOf(user);
      const row = await this.sync(customer.id);
      if (row && isOpen(row.status)) return this.portalUrl(row, true);

      // A payment page left open in another tab must not be paid as well.
      const open = await stripe.checkout.sessions.list({
        customer: customer.id,
        status: 'open',
        limit: 100,
      });
      for (const session of open.data) {
        await stripe.checkout.sessions.expire(session.id);
      }

      const planPage = `${process.env.FRONTEND_URL}/app/settings/plan`;
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        customer: customer.id,
        client_reference_id: String(user.id),
        line_items: [{ price: await this.priceId(purchase), quantity: 1 }],
        // Stripe never changes the currency of a customer already billed.
        currency: customer.currency ?? purchase.currency,
        success_url: `${planPage}?from=stripe`,
        cancel_url: planPage,
      });
      if (!session.url) throw new Error('Checkout session without URL');
      return session.url;
    });
  }

  /** URL of the customer portal: change plan, card, invoices, cancellation. */
  async portal(user: Buyer): Promise<string> {
    this.client();
    const row = await this.rowOf(user.id);
    if (!row?.stripeCustomerId) {
      throw new BadRequestException('No subscription to manage');
    }
    return this.asking(() => this.portalUrl(row, false));
  }

  /** Reads the user's subscription again, e.g. back from the payment page. */
  async refresh(userId: number): Promise<void> {
    const customerId = (await this.rowOf(userId))?.stripeCustomerId;
    if (!customerId || !this.stripe) return;
    await this.asking(() => this.sync(customerId));
  }

  /**
   * Cancels what the user pays, before their account is deleted. Throws when
   * Stripe doesn't answer: the account must then stay, or its owner would keep
   * paying for nothing.
   */
  async cancelBeforeDeletion(userId: number): Promise<void> {
    const row = await this.rowOf(userId);
    const customer = row?.stripeCustomerId;
    if (!customer) return;
    const stripe = this.stripe;
    if (!stripe) {
      if (isOpen(row.status)) {
        this.logger.error(
          `User ${userId} is deleted without STRIPE_SECRET_KEY: cancel subscription ${row.stripeSubscriptionId} in Stripe`,
          '',
        );
      }
      return;
    }
    await this.asking(async () => {
      try {
        const sessions = await stripe.checkout.sessions.list({
          customer,
          status: 'open',
          limit: 100,
        });
        for (const session of sessions.data) {
          await stripe.checkout.sessions.expire(session.id);
        }
        for (const subscription of await this.subscriptionsOf(customer)) {
          if (isOpen(subscription.status)) {
            await stripe.subscriptions.cancel(subscription.id);
          }
        }
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    });
  }

  /** Checks that an event comes from Stripe, from the body as received. */
  verifiedEvent(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ): Stripe.Event {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret || !this.stripe) {
      throw new ServiceUnavailableException('Stripe webhook not configured');
    }
    if (!rawBody || !signature) {
      throw new BadRequestException('Missing body or signature');
    }
    try {
      return this.stripe.webhooks.constructEvent(rawBody, signature, secret);
    } catch {
      throw new BadRequestException('Invalid signature');
    }
  }

  /**
   * Only the customer is taken from the event: the subscription is read again
   * from Stripe, so late, repeated or unordered events do no harm. Throws when
   * Stripe can't be read, and Stripe sends the event again later.
   */
  async handleEvent(event: Stripe.Event): Promise<void> {
    if (!(WEBHOOK_EVENTS as readonly string[]).includes(event.type)) return;
    const object = event.data.object as {
      id: string;
      customer?: string | { id: string } | null;
    };
    const customerId =
      event.type === 'customer.deleted' ? object.id : idOf(object.customer);
    if (customerId) await this.asking(() => this.sync(customerId));
  }

  /** Subscriptions past their period: the webhook may have missed the end. */
  @Cron('20 4 * * *')
  async refreshOverdue(): Promise<void> {
    if (!this.stripe) return;
    const rows = await this.billing().find({
      where: { periodEnd: LessThan(new Date()) },
    });
    for (const row of rows) {
      if (!row.stripeCustomerId || !isOpen(row.status)) continue;
      try {
        await this.sync(row.stripeCustomerId);
      } catch (error) {
        this.logError('Subscription refresh failed', error);
      }
    }
  }

  /**
   * Copies a customer's subscription from Stripe into the database. The row is
   * locked meanwhile: of two copies at the same time, the last to read Stripe
   * is the last to write.
   */
  private sync(customerId: string): Promise<Billing | null> {
    return this.db.transaction(async (manager) => {
      const rows = manager.getRepository(Billing);
      const row = await rows.findOne({
        where: { stripeCustomerId: customerId },
        lock: { mode: 'pessimistic_write' },
      });
      // Not a customer of this instance (several can share an account).
      if (!row) return null;
      return rows.save({ ...row, ...(await this.subscribed(customerId)) });
    });
  }

  private async subscribed(customerId: string): Promise<Subscribed> {
    let all: Stripe.Subscription[];
    try {
      all = await this.subscriptionsOf(customerId);
    } catch (error) {
      if (isMissing(error)) return NOT_SUBSCRIBED;
      throw error;
    }
    const copies = all
      .filter((subscription) => isOpen(subscription.status))
      .map((subscription) => this.copyOf(subscription));
    if (copies.length > 1) {
      this.logger.warn(
        `Stripe customer ${customerId} has ${copies.length} subscriptions`,
      );
    }
    // The one that gives the most: paid before unpaid, then the highest plan.
    const worth = (copy: Subscribed) =>
      givesPlan(copy.status) && copy.plan
        ? 1 + PAID_PLANS.indexOf(copy.plan)
        : 0;
    return copies.sort((a, b) => worth(b) - worth(a))[0] ?? NOT_SUBSCRIBED;
  }

  private copyOf(subscription: Stripe.Subscription): Subscribed {
    const item = subscription.items.data[0];
    const plan = item?.price.metadata?.[PLAN_LABEL];
    if (!isPaidPlan(plan)) {
      this.logger.error(
        `Subscription ${subscription.id} has a price without a "${PLAN_LABEL}" label: it gives no plan`,
        '',
      );
    }
    const periodEnd = date(item?.current_period_end);
    return {
      stripeSubscriptionId: subscription.id,
      plan: isPaidPlan(plan) ? plan : null,
      status: subscription.status,
      periodEnd,
      endsAt:
        date(subscription.cancel_at) ??
        (subscription.cancel_at_period_end ? periodEnd : null),
    };
  }

  private subscriptionsOf(customer: string): Promise<Stripe.Subscription[]> {
    return this.client()
      .subscriptions.list({ customer, status: 'all', limit: 100 })
      .autoPagingToArray({ limit: 1000 });
  }

  /** The user's only Stripe customer, created at the first purchase. */
  private async customerOf(user: Buyer): Promise<Stripe.Customer> {
    const stripe = this.client();
    const previous = (await this.rowOf(user.id))?.stripeCustomerId ?? null;
    if (previous) {
      const known = await this.existingCustomer(previous);
      if (known && known.email === user.mail) return known;
      if (known) {
        return stripe.customers.update(previous, { email: user.mail });
      }
    }
    // Two requests at once get the same customer, thanks to the key.
    const idempotencyKey = createHash('sha256')
      .update(
        [process.env.FRONTEND_URL, user.id, user.mail, previous].join('|'),
      )
      .digest('hex');
    const customer = await stripe.customers.create(
      { email: user.mail, metadata: { mmu_user_id: String(user.id) } },
      { idempotencyKey: `mmu-customer-${idempotencyKey}` },
    );
    await this.billing().upsert(
      {
        userId: user.id,
        stripeCustomerId: customer.id,
        ...NOT_SUBSCRIBED,
      },
      ['userId'],
    );
    return customer;
  }

  private async existingCustomer(id: string): Promise<Stripe.Customer | null> {
    try {
      const customer = await this.client().customers.retrieve(id);
      return customer.deleted ? null : (customer as Stripe.Customer);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  private async priceId({ plan, interval }: Purchase): Promise<string> {
    const key = lookupKey(plan, interval);
    const { data } = await this.client().prices.list({
      lookup_keys: [key],
      active: true,
      limit: 1,
    });
    if (!data[0]) {
      throw new Error(`No price ${key} in Stripe: run "npm run billing:setup"`);
    }
    return data[0].id;
  }

  /** `change`: open on the choice of plan, when Stripe allows a change. */
  private async portalUrl(row: Billing, change: boolean): Promise<string> {
    const subscription = row.stripeSubscriptionId;
    const canChange =
      change && subscription && row.status === 'active' && !row.endsAt;
    const session = await this.client().billingPortal.sessions.create({
      customer: row.stripeCustomerId!,
      configuration: await this.portalConfiguration(),
      return_url: `${process.env.FRONTEND_URL}/app/settings/plan?from=stripe`,
      ...(canChange && {
        flow_data: {
          type: 'subscription_update',
          subscription_update: { subscription },
        },
      }),
    });
    return session.url;
  }

  /** The portal set up by the script; without it, the account's default. */
  private async portalConfiguration(): Promise<string | undefined> {
    if (!this.portalId) {
      const { data } = await this.client().billingPortal.configurations.list({
        active: true,
        limit: 100,
      });
      this.portalId = data.find(
        ({ metadata }) => metadata?.[MMU_LABEL] === MMU_PORTAL,
      )?.id;
    }
    return this.portalId;
  }

  private client(): Stripe {
    if (!this.stripe) {
      throw new ServiceUnavailableException('Payments are not set up here');
    }
    return this.stripe;
  }

  private billing() {
    return this.db.getRepository(Billing);
  }

  private rowOf(userId: number): Promise<Billing | null> {
    return this.billing().findOneBy({ userId });
  }

  /** A problem with Stripe is not the user's fault, nor MMU's: 502. */
  private async asking<T>(ask: () => Promise<T>): Promise<T> {
    try {
      return await ask();
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logError('Stripe request failed', error);
      throw new BadGatewayException(
        'The payment service did not answer, try again later',
      );
    }
  }

  private logError(what: string, error: unknown) {
    const { message, stack } = error as Error;
    this.logger.error(`${what}: ${message}`, stack ?? '');
  }
}
