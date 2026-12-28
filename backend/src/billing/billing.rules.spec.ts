import { isOpen, planOfBilling } from './billing.rules';

const now = new Date('2027-01-15T12:00:00Z');
const later = new Date('2027-02-01T00:00:00Z');
const before = new Date('2027-01-01T00:00:00Z');

const row = (fields: Partial<Parameters<typeof planOfBilling>[0]>) => ({
  plan: null,
  status: null,
  grantedPlan: null,
  grantedUntil: null,
  ...fields,
});

describe('planOfBilling', () => {
  it('is Free without a row, or with an empty one', () => {
    expect(planOfBilling(null, now)).toBe('free');
    expect(planOfBilling(row({}), now)).toBe('free');
  });

  it.each([
    ['active', 'pro'],
    // A payment failed and Stripe tries again: the plan is kept.
    ['past_due', 'pro'],
    ['unpaid', 'free'],
    ['paused', 'free'],
    ['incomplete', 'free'],
    ['canceled', 'free'],
  ])('a %s Pro subscription gives %s', (status, plan) => {
    expect(planOfBilling(row({ plan: 'pro', status }), now)).toBe(plan);
  });

  it('gives the plan set by an admin until its date', () => {
    const granted = { grantedPlan: 'max' as const };
    expect(planOfBilling(row({ ...granted, grantedUntil: later }), now)).toBe(
      'max',
    );
    expect(planOfBilling(row({ ...granted, grantedUntil: before }), now)).toBe(
      'free',
    );
  });

  it('gives the highest of the two', () => {
    const subscribed = { plan: 'pro' as const, status: 'active' };
    expect(
      planOfBilling(
        row({ ...subscribed, grantedPlan: 'max', grantedUntil: later }),
        now,
      ),
    ).toBe('max');
    expect(
      planOfBilling(
        row({
          plan: 'max',
          status: 'active',
          grantedPlan: 'pro',
          grantedUntil: later,
        }),
        now,
      ),
    ).toBe('max');
  });
});

describe('isOpen', () => {
  it('counts an unpaid or paused subscription, not one that is over', () => {
    for (const status of ['active', 'past_due', 'unpaid', 'paused']) {
      expect(isOpen(status)).toBe(true);
    }
    for (const status of ['canceled', 'incomplete_expired', null]) {
      expect(isOpen(status)).toBe(false);
    }
  });
});
