import { CATALOG, WEBHOOK_EVENTS } from './stripe-catalog';
import { setupStripe } from './setup-stripe';

const INSTANCE = {
  frontendUrl: 'https://mmu.example.org',
  backendUrl: 'https://api.example.org',
};

/** A Stripe account in memory: objects are kept as they were created. */
const account = () => {
  let count = 0;
  const list = (items: any[]) => ({
    autoPagingToArray: async () => items,
  });
  const collection = (prefix: string, extra = {}) => {
    const items: any[] = [];
    return {
      items,
      list: () => list(items),
      create: async (params: any) => {
        const item = { id: `${prefix}_${++count}`, ...extra, ...params };
        items.push(item);
        return item;
      },
      update: async (id: string, params: any) =>
        Object.assign(
          items.find((item) => item.id === id),
          params,
        ),
    };
  };
  const prices = collection('price', { active: true });
  return {
    products: collection('prod'),
    webhookEndpoints: collection('we', { secret: 'whsec_new' }),
    billingPortal: { configurations: collection('bpc') },
    prices: {
      ...prices,
      list: async ({ lookup_keys: [key] }: any) => ({
        data: prices.items.filter((p) => p.active && p.lookup_key === key),
      }),
      create: async (params: any) => {
        for (const price of prices.items) {
          if (price.lookup_key === params.lookup_key) price.lookup_key = null;
        }
        const price = await prices.create(params);
        // Stripe also lists the default currency among the options.
        price.currency_options.eur = {
          unit_amount: params.unit_amount,
          tax_behavior: params.tax_behavior,
        };
        return price;
      },
    },
  };
};

describe('setupStripe', () => {
  const run = async (stripe: any, instance = INSTANCE) => {
    const lines: string[] = [];
    const result = await setupStripe(stripe, instance, (l) => lines.push(l));
    return { ...result, lines };
  };

  it('creates what is sold, the portal and the webhook', async () => {
    const stripe = account();
    const { webhookSecret } = await run(stripe);
    expect(webhookSecret).toBe('whsec_new');
    expect(stripe.products.items.map((p) => p.name)).toEqual([
      'MMU Pro',
      'MMU Max',
    ]);
    const [pro, max] = stripe.products.items;
    expect(
      stripe.prices.items.map((p) => [
        p.lookup_key,
        p.product,
        p.metadata.plan,
        p.recurring.interval,
      ]),
    ).toEqual([
      ['mmu_pro_month', pro.id, 'pro', 'month'],
      ['mmu_pro_year', pro.id, 'pro', 'year'],
      ['mmu_max_month', max.id, 'max', 'month'],
    ]);
    const ids = stripe.prices.items.map((p) => p.id);
    expect(
      stripe.billingPortal.configurations.items[0].features.subscription_update
        .products,
    ).toEqual([
      { product: pro.id, prices: ids.slice(0, 2) },
      { product: max.id, prices: ids.slice(2) },
    ]);
    expect(stripe.webhookEndpoints.items).toMatchObject([
      {
        url: 'https://api.example.org/billing/webhook',
        enabled_events: [...WEBHOOK_EVENTS],
      },
    ]);
  });

  it('changes nothing when run again', async () => {
    const stripe = account();
    await run(stripe);
    const { webhookSecret, lines } = await run(stripe);
    // Stripe gives the secret at creation only.
    expect(webhookSecret).toBeNull();
    expect(lines.filter((line) => line.includes('created'))).toEqual([]);
    expect(stripe.products.items).toHaveLength(2);
    expect(stripe.prices.items).toHaveLength(CATALOG.length);
    expect(stripe.billingPortal.configurations.items).toHaveLength(1);
    expect(stripe.webhookEndpoints.items).toHaveLength(1);
  });

  it('replaces a price whose amount is not the one of the catalogue', async () => {
    const stripe = account();
    await run(stripe);
    const old = stripe.prices.items[0];
    old.currency_options.usd.unit_amount = 1;
    await run(stripe);
    expect(old.active).toBe(false);
    const replacement = stripe.prices.items[stripe.prices.items.length - 1];
    expect(replacement.lookup_key).toBe('mmu_pro_month');
    // The portal offers the new one only.
    expect(
      stripe.billingPortal.configurations.items[0].features.subscription_update
        .products[0].prices,
    ).toEqual([replacement.id, stripe.prices.items[1].id]);
  });

  it('has no webhook on a machine Stripe cannot reach', async () => {
    const stripe = account();
    const { webhookSecret, lines } = await run(stripe, {
      ...INSTANCE,
      backendUrl: 'http://localhost:3000',
    });
    expect(webhookSecret).toBeNull();
    expect(stripe.webhookEndpoints.items).toEqual([]);
    expect(lines[lines.length - 1]).toContain('stripe listen --forward-to');
  });
});
