import { INestApplication, Module } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import * as path from 'path';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { SettingsService } from '../src/BaseEntities/setting/setting.service';
import { User } from '../src/BaseEntities/users/entities/user.entity';
import { BillingModule } from '../src/billing/billing.module';
import { Billing } from '../src/billing/entities/billing.entity';
import { PaymentsService } from '../src/billing/payments.service';
import { STRIPE_CLIENT } from '../src/billing/stripe.client';
import { jsonBody } from '../src/config/json-body';
import { PlansModule } from '../src/plans/plans.module';
import { PlansService } from '../src/plans/plans.service';
import { SubscriptionCheckModule } from '../src/subscription-check/subscription-check.module';
import { TokenVersionService } from '../src/token-version/token-version.service';
import { FakeStripe } from './fake-stripe';

/**
 * Plans bought, changed, cancelled and given, through the real routes and a
 * real MariaDB; only Stripe is faked (its signatures are real):
 *
 *   E2E_DB_DATABASE=mmu_e2e npm run test:e2e -- billing
 *
 * The schema of that database is dropped and recreated. Without the variable
 * the suite is skipped.
 */
const DATABASE = process.env.E2E_DB_DATABASE;
const describeDb = DATABASE ? describe : describe.skip;

const SECRET = 'e2e-billing-secret';
const WEBHOOK_SECRET = 'whsec_e2e';
const ENV = {
  JWT_SECRET: SECRET,
  PLANS_ENABLED: 'true',
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  FRONTEND_URL: 'https://mmu.example.org',
};

@Module({
  providers: [
    {
      provide: SettingsService,
      useValue: { isAdmin: async (id: number) => id === 1 },
    },
    {
      provide: TokenVersionService,
      useValue: { checkToken: async () => undefined },
    },
  ],
  exports: [SettingsService, TokenVersionService],
})
class FakesModule {}

describeDb('billing (e2e, real DB)', () => {
  let app: INestApplication;
  let db: DataSource;
  let payments: PaymentsService;
  let stripe: FakeStripe;
  let user: User;
  let token: string;
  let adminToken: string;
  const saved = { ...process.env };

  const http = () => request(app.getHttpServer());
  const as = (bearer: string, req: request.Test) =>
    req.set('Authorization', `Bearer ${bearer}`);
  const sign = (sub: number, claims = {}) =>
    app
      .get(JwtService)
      .signAsync(
        { sub, isEmailConfirmed: true, ...claims },
        { secret: SECRET },
      );
  const PRO = { plan: 'pro', interval: 'month', currency: 'eur' };
  const buy = (body: object = PRO) =>
    as(token, http().post('/billing/checkout')).send(body);
  const page = async () =>
    (await as(token, http().get('/billing')).expect(200)).body;
  const row = () => db.getRepository(Billing).findOneBy({ userId: user.id });
  const last = (list: any[]) => list[list.length - 1];
  const lastSession = () => last(stripe.sessions_);

  /** An event as Stripe sends it. */
  const event = (type: string, object: object, secret = WEBHOOK_SECRET) => {
    const payload = JSON.stringify(
      { id: 'evt_1', object: 'event', type, data: { object } },
      null,
      2,
    );
    return http()
      .post('/billing/webhook')
      .set('Content-Type', 'application/json')
      .set(
        'stripe-signature',
        stripe.webhooks.generateTestHeaderString({ payload, secret }),
      )
      .send(payload);
  };
  const updated = (subscription: { customer: string }) =>
    event('customer.subscription.updated', subscription);

  beforeAll(async () => {
    Object.assign(process.env, ENV);
    const moduleRef = await Test.createTestingModule({
      imports: [
        { module: FakesModule, global: true },
        JwtModule.register({ global: true }),
        TypeOrmModule.forRoot({
          type: 'mariadb',
          host: process.env.DB_HOST ?? 'db',
          port: Number(process.env.E2E_DB_PORT ?? 3306),
          username: process.env.DB_USER,
          password: process.env.DB_PASS,
          database: DATABASE,
          // As in the app, the billing table comes from its module.
          entities: [path.join(__dirname, '../src/**/!(billing).entity.ts')],
          autoLoadEntities: true,
          synchronize: true,
          dropSchema: true,
        }),
        SubscriptionCheckModule,
        PlansModule,
        BillingModule,
      ],
    })
      .overrideProvider(STRIPE_CLIENT)
      .useValue((stripe = new FakeStripe()))
      .compile();
    app = moduleRef.createNestApplication();
    // As in main.ts: the webhook needs the body as received.
    app.use(jsonBody('1mb'));
    await app.init();
    db = moduleRef.get(DataSource);
    payments = moduleRef.get(PaymentsService);
    await db
      .getRepository(User)
      .save({ mail: 'admin@example.org', name: 'admin', password: 'x' });
    adminToken = await sign(1);
  }, 60000);

  let count = 0;
  beforeEach(async () => {
    stripe.down = false;
    const name = `user${++count}`;
    user = await db
      .getRepository(User)
      .save({ mail: `${name}@example.org`, name, password: 'x' });
    token = await sign(user.id);
  });

  afterAll(async () => {
    await app?.close();
    for (const key of Object.keys(ENV)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('needs a login, and starts on Free', async () => {
    await http().get('/billing').expect(401);
    await http().post('/billing/checkout').send(PRO).expect(401);
    expect(await page()).toMatchObject({
      plan: 'free',
      payments: true,
      subscription: null,
      granted: null,
    });
    expect(await row()).toBeNull();
  });

  it('buys a plan: payment page, then Pro on the way back', async () => {
    const { body } = await buy().expect(200);
    expect(body.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    expect(lastSession()).toMatchObject({
      mode: 'subscription',
      line_items: [{ price: 'price_pro_month', quantity: 1 }],
      currency: 'eur',
      success_url: 'https://mmu.example.org/app/settings/plan?from=stripe',
    });
    // Nothing is given before the payment.
    expect((await page()).plan).toBe('free');

    stripe.pay(lastSession());
    const back = await as(token, http().post('/billing/refresh')).expect(200);
    expect(back.body).toMatchObject({
      plan: 'pro',
      subscription: { plan: 'pro', status: 'active', endsAt: null },
    });
    expect(await app.get(PlansService).limitsOf(user.id)).toMatchObject({
      projects: null,
      apiAccess: true,
    });
  });

  it('refuses an unknown plan, interval or currency', async () => {
    for (const wrong of [
      { plan: 'free' },
      { interval: 'week' },
      { currency: 'gbp' },
    ]) {
      await buy({ ...PRO, ...wrong }).expect(400);
    }
  });

  it('keeps one customer, and one payment page open', async () => {
    await buy().expect(200);
    const first = lastSession();
    await buy({ ...PRO, plan: 'max', currency: 'usd' }).expect(200);
    expect(first.status).toBe('expired');
    expect(lastSession()).toMatchObject({
      customer: first.customer,
      currency: 'usd',
    });
    // Two clicks at the same time, for someone new.
    const other = await db
      .getRepository(User)
      .save({ mail: 'twice@example.org', name: 'twice', password: 'x' });
    token = await sign(other.id);
    await Promise.all([buy(), buy()]);
    expect(
      Object.values(stripe.customers_).filter(
        (c) => c.email === 'twice@example.org',
      ),
    ).toHaveLength(1);
  });

  it('never sells a second subscription: the portal opens instead', async () => {
    await buy();
    // Paid, but the webhook has not come yet.
    const subscription = stripe.pay(lastSession());
    const sessions = stripe.sessions_.length;
    const { body } = await buy({ ...PRO, plan: 'max' }).expect(200);
    expect(body.url).toMatch(/^https:\/\/billing\.stripe\.com\//);
    expect(stripe.sessions_).toHaveLength(sessions);
    expect(last(stripe.portals)).toMatchObject({
      customer: subscription.customer,
      configuration: 'bpc_mmu',
      flow_data: {
        type: 'subscription_update',
        subscription_update: { subscription: subscription.id },
      },
    });
    // An unpaid one too: its invoice is paid in the portal.
    subscription.status = 'unpaid';
    await buy().expect(200);
    expect(stripe.sessions_).toHaveLength(sessions);
    expect(last(stripe.portals).flow_data).toBeUndefined();
    expect((await page()).plan).toBe('free');
  });

  it('follows the subscription through the webhook', async () => {
    await buy();
    const subscription = stripe.pay(lastSession());
    await updated(subscription).expect(200);
    expect((await page()).plan).toBe('pro');

    // Moved to Max in the portal.
    subscription.items.data[0].price.metadata.plan = 'max';
    await updated(subscription).expect(200);
    expect((await page()).plan).toBe('max');

    // A payment fails: Stripe tries again, the plan stays.
    subscription.status = 'past_due';
    await updated(subscription).expect(200);
    expect(await page()).toMatchObject({
      plan: 'max',
      subscription: { status: 'past_due' },
    });

    // Cancelled for the end of the period: kept until then.
    subscription.status = 'active';
    subscription.cancel_at_period_end = true;
    await updated(subscription).expect(200);
    const { plan, subscription: shown } = await page();
    expect(plan).toBe('max');
    expect(shown.renewsAt).toBeNull();
    expect(new Date(shown.endsAt).getTime()).toBeGreaterThan(Date.now());

    subscription.status = 'canceled';
    await event('customer.subscription.deleted', subscription).expect(200);
    expect(await page()).toMatchObject({ plan: 'free', subscription: null });

    // An old event arrives late: Stripe's current state counts.
    await updated({ ...subscription, status: 'active' } as any).expect(200);
    expect((await page()).plan).toBe('free');
  });

  it('accepts only events signed by Stripe', async () => {
    await buy();
    const subscription = stripe.pay(lastSession());
    await event('customer.subscription.updated', subscription, 'whsec_other')
      // Neither a wrong signature nor a missing one.
      .expect(400);
    await http().post('/billing/webhook').send({ type: 'x' }).expect(400);
    expect((await page()).plan).toBe('free');
  });

  it('ignores the customers of another instance, and other events', async () => {
    await event('customer.subscription.updated', {
      id: 'sub_x',
      customer: 'cus_elsewhere',
    }).expect(200);
    await event('charge.succeeded', { id: 'ch_1' }).expect(200);
  });

  it('Stripe down: the webhook asks to be called again, buying says so', async () => {
    await buy();
    const subscription = stripe.pay(lastSession());
    stripe.down = true;
    await updated(subscription).expect(502);
    await buy().expect(502);
    // Reading the plan never asks Stripe.
    expect((await page()).plan).toBe('free');
    stripe.down = false;
    await updated(subscription).expect(200);
    expect((await page()).plan).toBe('pro');
  });

  it('checks daily the subscriptions past their period', async () => {
    await buy();
    const subscription = stripe.pay(lastSession(), 'active', -1);
    await as(token, http().post('/billing/refresh'));
    expect((await page()).plan).toBe('pro');
    // The event of the end never came.
    subscription.status = 'canceled';
    await payments.refreshOverdue();
    expect((await page()).plan).toBe('free');
  });

  it('follows the email of the account, and a customer deleted in Stripe', async () => {
    await buy();
    const { customer } = lastSession();
    await db.getRepository(User).update(user.id, { mail: 'new@example.org' });
    await buy();
    expect(stripe.customers_[customer].email).toBe('new@example.org');

    await updated(stripe.pay(lastSession()));
    expect((await page()).plan).toBe('pro');
    delete stripe.customers_[customer];
    await event('customer.deleted', { id: customer }).expect(200);
    expect((await page()).plan).toBe('free');
    await buy().expect(200);
    expect(lastSession().customer).not.toBe(customer);
  });

  describe('deleting the account', () => {
    it('cancels the subscription and the open payment page', async () => {
      await buy();
      const subscription = stripe.pay(lastSession());
      await updated(subscription);
      await stripe.checkout.sessions.create({
        customer: subscription.customer,
      });
      await payments.cancelBeforeDeletion(user.id);
      expect(subscription.status).toBe('canceled');
      expect(lastSession().status).toBe('expired');
      // The row goes with the user.
      await db.getRepository(User).delete(user.id);
      expect(await row()).toBeNull();
    });

    it('stops when Stripe does not answer, not for who never paid', async () => {
      stripe.down = true;
      await payments.cancelBeforeDeletion(user.id);
      stripe.down = false;
      await buy();
      stripe.down = true;
      await expect(
        payments.cancelBeforeDeletion(user.id),
      ).rejects.toMatchObject({ status: 502 });
    });
  });

  describe('plan given by an administrator', () => {
    const url = () => `/user-management/users/${user.id}/plan`;
    const give = (body: object, bearer = adminToken) =>
      as(bearer, http().put(url())).send(body);

    it('lasts until its date, next to a subscription', async () => {
      const { body } = await give({ plan: 'max', until: '2099-12-31' });
      expect(body).toMatchObject({ plan: 'max', granted: { plan: 'max' } });
      expect((await page()).plan).toBe('max');

      // Buying Pro meanwhile changes nothing, and does not lose the gift.
      await buy();
      await updated(stripe.pay(lastSession()));
      expect(await page()).toMatchObject({
        plan: 'max',
        subscription: { plan: 'pro' },
      });
      await db
        .getRepository(Billing)
        .update(user.id, { grantedUntil: new Date(Date.now() - 1000) });
      expect(await page()).toMatchObject({ plan: 'pro', granted: null });
    });

    it('can be taken back', async () => {
      await give({ plan: 'pro', until: '2099-12-31' }).expect(200);
      await give({ plan: null }).expect(200);
      expect(await page()).toMatchObject({ plan: 'free', granted: null });
    });

    it('refuses a past date, an unknown plan or user, and non-admins', async () => {
      await give({ plan: 'pro', until: '2020-01-01' }).expect(400);
      await give({ plan: 'pro', until: '2099-13-45' }).expect(400);
      await give({ plan: 'pro' }).expect(400);
      await give({ plan: 'gold', until: '2099-12-31' }).expect(400);
      await give({ plan: 'pro', until: '2099-12-31' }, token).expect(403);
      await as(token, http().get(url())).expect(403);
      await as(
        adminToken,
        http().get('/user-management/users/99999/plan'),
      ).expect(404);
      expect(await row()).toBeNull();
    });
  });

  it('an impersonating admin sees the plan but cannot buy', async () => {
    token = await sign(user.id, { impersonatedBy: 1 });
    await page();
    await buy().expect(403);
    await as(token, http().post('/billing/portal')).expect(403);
  });

  it('plans off: no plan, nothing to buy', async () => {
    process.env.PLANS_ENABLED = 'false';
    try {
      expect(await page()).toMatchObject({ plan: null, payments: false });
      await buy().expect(404);
    } finally {
      process.env.PLANS_ENABLED = 'true';
    }
  });
});
