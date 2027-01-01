import type { IRequestRate } from '../interfaces/i-request-rate.js';

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;

/**
 * The limits against signing strangers up (F50, design part 2 §10.1). The one for an IP address is with the other limits of the
 * routes, in `requestRates`.
 */
export const signUpRates = {
  /** Mails of one kind to one address: long enough that nobody is flooded, short enough for somebody who lost the first. */
  mailGap: { maxRequests: 1, windowMs: 10 * minuteMs },
  /** Such mails in any 24 hours: enough for a person with trouble, and no nuisance to a stranger. */
  mailsADay: 3,
  /** One of {@link mailsADay}. Each counts from its own mail, so there are never more, not even where two days meet. */
  mailOfTheDay: { maxRequests: 1, windowMs: 24 * hourMs },
  /** Sign-ups on the whole page, from however many networks: more than honest readers send, and few enough to keep the sender's name. */
  page: { maxRequests: 500, windowMs: hourMs },
  /** People whom the API asks to confirm, for the whole page. It is a count of its own: a leaked key must not close the form. */
  invites: { maxRequests: 500, windowMs: hourMs },
  /** Messages to the team that sign-up is paused, however many are refused. */
  pauseReport: { maxRequests: 1, windowMs: hourMs },
} as const satisfies Readonly<Record<string, IRequestRate | number>>;
