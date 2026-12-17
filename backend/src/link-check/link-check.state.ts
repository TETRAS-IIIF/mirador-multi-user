import { CheckResult } from './link-checker';
import { LinkStatus } from './link-check.types';
import { LinkCheck } from './entities/link-check.entity';

/** The fields of a row that a check changes. */
export type LinkState = Pick<
  LinkCheck,
  | 'status'
  | 'problem'
  | 'httpStatus'
  | 'detail'
  | 'brokenMediaCount'
  | 'consecutiveFailures'
  | 'lastCheckedAt'
  | 'lastOkAt'
  | 'brokenSince'
  | 'notifiedAt'
>;

/** What the owner should be told: it broke, it works again, or nothing. */
export type LinkEvent = 'broke' | 'recovered' | null;

export interface Transition {
  state: LinkState;
  event: LinkEvent;
}

export interface TransitionOptions {
  /** Daily runs failed in a row before a link counts as broken. */
  brokenAfter: number;
  /**
   * A check asked by a user: it can clear a problem or refresh its reason,
   * but never makes a link "broken" by itself (repeated clicks would).
   */
  manual?: boolean;
  /** media_unavailable: how many media are broken. */
  brokenMediaCount?: number | null;
}

/**
 * Next state of a link after a check. `previous` is null the first time.
 * The owner is told once when the link breaks, and once when it works again
 * (only if they were told it broke).
 */
export function nextLinkState(
  previous: LinkState | null,
  result: CheckResult,
  now: Date,
  options: TransitionOptions,
): Transition {
  if (!result.problem) {
    return {
      state: {
        status: LinkStatus.OK,
        problem: null,
        httpStatus: result.httpStatus,
        detail: null,
        brokenMediaCount: null,
        consecutiveFailures: 0,
        lastCheckedAt: now,
        lastOkAt: now,
        brokenSince: null,
        notifiedAt: null,
      },
      event:
        previous?.status === LinkStatus.BROKEN && previous.notifiedAt
          ? 'recovered'
          : null,
    };
  }

  const failures = options.manual
    ? (previous?.consecutiveFailures ?? 0)
    : (previous?.consecutiveFailures ?? 0) + 1;
  const wasBroken = previous?.status === LinkStatus.BROKEN;
  const broken =
    wasBroken || (!options.manual && failures >= options.brokenAfter);
  const status = broken ? LinkStatus.BROKEN : LinkStatus.SUSPECT;
  const notify = broken && !previous?.notifiedAt;
  return {
    state: {
      status,
      problem: result.problem,
      httpStatus: result.httpStatus,
      detail: result.detail,
      brokenMediaCount: options.brokenMediaCount ?? null,
      consecutiveFailures: failures,
      lastCheckedAt: now,
      lastOkAt: previous?.lastOkAt ?? null,
      brokenSince: broken ? (previous?.brokenSince ?? now) : null,
      // Set by the service once the mail is sent (or skipped on purpose).
      notifiedAt: previous?.notifiedAt ?? null,
    },
    event: notify ? 'broke' : null,
  };
}
