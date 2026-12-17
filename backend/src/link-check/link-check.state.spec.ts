import { nextLinkState, LinkState } from './link-check.state';
import { LinkStatus } from './link-check.types';
import { CheckResult } from './link-checker';

const NOW = new Date('2026-12-15T03:00:00Z');
const LATER = new Date('2026-12-16T03:00:00Z');
const OK: CheckResult = { problem: null, httpStatus: 200, detail: null };
const DOWN: CheckResult = {
  problem: 'http_error',
  httpStatus: 404,
  detail: 'HTTP 404',
};
const options = { brokenAfter: 2 };

describe('nextLinkState', () => {
  it('first failure: suspect, no mail', () => {
    const { state, event } = nextLinkState(null, DOWN, NOW, options);
    expect(state).toMatchObject({
      status: LinkStatus.SUSPECT,
      consecutiveFailures: 1,
      brokenSince: null,
    });
    expect(event).toBeNull();
  });

  it('second failure in a row: broken, mail', () => {
    const first = nextLinkState(null, DOWN, NOW, options).state;
    const { state, event } = nextLinkState(first, DOWN, LATER, options);
    expect(state).toMatchObject({
      status: LinkStatus.BROKEN,
      consecutiveFailures: 2,
      brokenSince: LATER,
    });
    expect(event).toBe('broke');
  });

  it('broken and already told: no new mail, brokenSince kept', () => {
    const told: LinkState = {
      ...nextLinkState(
        nextLinkState(null, DOWN, NOW, options).state,
        DOWN,
        NOW,
        options,
      ).state,
      notifiedAt: NOW,
    };
    const { state, event } = nextLinkState(told, DOWN, LATER, options);
    expect(event).toBeNull();
    expect(state.brokenSince).toEqual(NOW);
    expect(state.notifiedAt).toEqual(NOW);
  });

  it('a success in between resets the count', () => {
    const first = nextLinkState(null, DOWN, NOW, options).state;
    const back = nextLinkState(first, OK, NOW, options);
    expect(back.state).toMatchObject({
      status: LinkStatus.OK,
      consecutiveFailures: 0,
    });
    expect(back.event).toBeNull();
    expect(nextLinkState(back.state, DOWN, LATER, options).state.status).toBe(
      LinkStatus.SUSPECT,
    );
  });

  it('works again after a mail: recovered', () => {
    const told = {
      ...nextLinkState(null, DOWN, NOW, { brokenAfter: 1 }).state,
      notifiedAt: NOW,
    };
    const { state, event } = nextLinkState(told, OK, LATER, options);
    expect(event).toBe('recovered');
    expect(state).toMatchObject({
      status: LinkStatus.OK,
      notifiedAt: null,
      brokenSince: null,
      lastOkAt: LATER,
    });
  });

  it('works again without a mail sent: no recovered mail', () => {
    const broken = nextLinkState(null, DOWN, NOW, { brokenAfter: 1 }).state;
    expect(nextLinkState(broken, OK, LATER, options).event).toBeNull();
  });

  it('manual check never makes a link broken, nor counts', () => {
    let state: LinkState | null = null;
    for (let i = 0; i < 5; i++) {
      state = nextLinkState(state, DOWN, NOW, {
        ...options,
        manual: true,
      }).state;
    }
    expect(state).toMatchObject({
      status: LinkStatus.SUSPECT,
      consecutiveFailures: 0,
    });
  });

  it('manual check keeps a broken link broken and can clear it', () => {
    const broken = nextLinkState(null, DOWN, NOW, { brokenAfter: 1 }).state;
    expect(
      nextLinkState(broken, DOWN, LATER, { ...options, manual: true }).state
        .status,
    ).toBe(LinkStatus.BROKEN);
    expect(
      nextLinkState(broken, OK, LATER, { ...options, manual: true }).state
        .status,
    ).toBe(LinkStatus.OK);
  });
});
