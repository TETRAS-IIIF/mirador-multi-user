import type Stripe from 'stripe';
import { createStripeClient } from '../src/billing/stripe.client';

type Subscription = {
  id: string;
  customer: string;
  status: string;
  cancel_at: number | null;
  cancel_at_period_end: boolean;
  items: { data: any[] };
};

const missing = () =>
  Object.assign(new Error('No such object'), { code: 'resource_missing' });

/** The part of Stripe that MMU uses, in memory. Signatures are the real ones. */
export class FakeStripe {
  private count = 0;
  readonly customers_: Record<string, any> = {};
  readonly subscriptions_: Subscription[] = [];
  readonly sessions_: any[] = [];
  readonly portals: any[] = [];
  /** Set to make every call fail, as when Stripe is down. */
  down = false;

  readonly webhooks: Stripe['webhooks'] =
    createStripeClient('sk_test_fake')!.webhooks;

  private id = (prefix: string) => `${prefix}_${++this.count}`;
  private check() {
    if (this.down) throw new Error('connect ECONNREFUSED');
  }

  /** What Stripe does when the customer pays on a payment page. */
  pay(session: any, status = 'active', days = 30): Subscription {
    session.status = 'complete';
    const [, plan] = session.line_items[0].price.split('_');
    const subscription = {
      id: this.id('sub'),
      customer: session.customer,
      status,
      cancel_at: null,
      cancel_at_period_end: false,
      items: {
        data: [
          {
            price: { metadata: { plan } },
            current_period_end: Math.floor(Date.now() / 1000) + days * 86400,
          },
        ],
      },
    };
    this.subscriptions_.push(subscription);
    return subscription;
  }

  private readonly byKey: Record<string, any> = {};
  customers = {
    create: async (params: any, options: { idempotencyKey: string }) => {
      this.check();
      const known = this.byKey[options.idempotencyKey];
      if (known) return known;
      const customer = { id: this.id('cus'), currency: null, ...params };
      this.byKey[options.idempotencyKey] = customer;
      return (this.customers_[customer.id] = customer);
    },
    retrieve: async (id: string) => {
      this.check();
      if (!this.customers_[id]) throw missing();
      return this.customers_[id];
    },
    update: async (id: string, params: any) =>
      Object.assign(this.customers_[id], params),
  };

  subscriptions = {
    list: ({ customer }: any) => ({
      autoPagingToArray: async () => {
        this.check();
        if (!this.customers_[customer]) throw missing();
        return this.subscriptions_.filter((s) => s.customer === customer);
      },
    }),
    cancel: async (id: string) => {
      this.check();
      this.subscriptions_.find((s) => s.id === id)!.status = 'canceled';
    },
  };

  prices = {
    list: async ({ lookup_keys: [key] }: any) => ({
      data: [{ id: `price_${key.split('_')[1]}_${key.split('_')[2]}` }],
    }),
  };

  checkout = {
    sessions: {
      list: async ({ customer, status }: any) => {
        this.check();
        return {
          data: this.sessions_.filter(
            (s) => s.customer === customer && s.status === status,
          ),
        };
      },
      expire: async (id: string) => {
        this.sessions_.find((s) => s.id === id).status = 'expired';
      },
      create: async (params: any) => {
        const id = this.id('cs');
        const session = {
          ...params,
          id,
          status: 'open',
          url: `https://checkout.stripe.com/${id}`,
        };
        this.sessions_.push(session);
        return session;
      },
    },
  };

  billingPortal = {
    configurations: {
      list: async () => ({
        data: [
          { id: 'bpc_other', metadata: {} },
          { id: 'bpc_mmu', metadata: { mmu: 'plans' } },
        ],
      }),
    },
    sessions: {
      create: async (params: any) => {
        this.portals.push(params);
        return { url: `https://billing.stripe.com/${this.portals.length}` };
      },
    },
  };
}
