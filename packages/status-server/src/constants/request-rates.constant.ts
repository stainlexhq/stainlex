import { RouteLimit } from '../enums/route-limit.enum.js';
import type { IRequestRate } from '../interfaces/i-request-rate.js';

const minuteMs = 60_000;

/** The request limits by name (F50, design appendix §D; for sign-ups, design part 2 §10.1). */
export const requestRates: Readonly<Record<RouteLimit, IRequestRate>> = {
  /** For a session. */
  [RouteLimit.read]: { maxRequests: 300, windowMs: minuteMs },
  /** For a session. */
  [RouteLimit.write]: { maxRequests: 30, windowMs: minuteMs },
  /** For an IP address. */
  [RouteLimit.open]: { maxRequests: 300, windowMs: minuteMs },
  /**
   * For an IP address, which a whole office shares, and one sign-in at a provider is about three requests.
   * {@link accountSignInRate} is the one for an account.
   */
  [RouteLimit.signIn]: { maxRequests: 60, windowMs: 10 * minuteMs },
  /** For an IP address and a form, and only for whole ones; `SignUpLimitService` counts them. */
  [RouteLimit.signUp]: { maxRequests: 10, windowMs: 60 * minuteMs },
  /** For an API key. */
  [RouteLimit.api]: { maxRequests: 60, windowMs: minuteMs },
};

/** Tries to sign in to one account from one address, which for a link by email is also the most mails they can cause (F50, design appendix §D). */
export const accountSignInRate: IRequestRate = { maxRequests: 5, windowMs: 60 * minuteMs };

/**
 * Sign-in links by email to one mailbox, wherever they are asked for, so that nobody can flood it (F50, design part 2 §9.4).
 * It is well over {@link accountSignInRate}, or one stranger could use it up and shut the person out.
 */
export const signInMailRate: IRequestRate = { maxRequests: 20, windowMs: 60 * minuteMs };

/** The same for one browser in which the person has signed in before. They do not count for {@link signInMailRate}. */
export const knownBrowserMailRate: IRequestRate = { maxRequests: 5, windowMs: 60 * minuteMs };

/** Lines in the host's log about one mailbox that has had all of {@link signInMailRate}. */
export const fullMailboxReportRate: IRequestRate = { maxRequests: 1, windowMs: 60 * minuteMs };
