import type { IStatusStore } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import {
  accountSignInRate,
  fullMailboxReportRate,
  knownBrowserMailRate,
  requestRates,
  signInMailRate,
} from '../constants/request-rates.constant.js';
import type { RouteLimit } from '../enums/route-limit.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IRateWindowRow } from '../interfaces/i-rate-window-row.js';
import type { IRequestRate } from '../interfaces/i-request-rate.js';
import { toAddressBlock } from './address-block.function.js';
import { hashText } from './hash-text.function.js';

/**
 * Counts one request in its window, or begins a new window when the last one is over. It changes no row when the window
 * is full, and that is how a refusal shows.
 *
 * @remarks
 * `?3` is the start of the oldest window that is over. A window that begins after `?4`, more than its own length from now,
 * was counted by a clock that has since been set back; without that condition it would hold until the time comes round
 * again.
 */
const countStatement = `INSERT INTO rateCount (bucket, windowStart, count) VALUES (?1, ?2, 1)
  ON CONFLICT (bucket) DO UPDATE SET
    count = CASE WHEN windowStart > ?3 AND windowStart <= ?4 THEN count + 1 ELSE 1 END,
    windowStart = CASE WHEN windowStart > ?3 AND windowStart <= ?4 THEN windowStart ELSE ?2 END
  WHERE count < ?5 OR windowStart <= ?3 OR windowStart > ?4`;

/**
 * Makes the key of a count in `rateCount`.
 *
 * @param bucketParts - what names the count.
 * @returns a hash, so that no address can be read in the database.
 */
export function toRateBucket(bucketParts: readonly string[]): Promise<string> {
  return hashText(JSON.stringify(bucketParts));
}

/**
 * Holds the limits on how many requests may come (F50, design part 3 §15 and appendix §D).
 *
 * @remarks
 * The counts are in the database, so they hold over a restart and over two servers. A request within its limit costs one
 * statement for one row, and one over it writes nothing. A window begins with its first request, so up to twice the limit
 * can pass where two windows meet.
 */
export class RateLimitService {
  /**
   * @param store - where the counts are.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly clock: IClock,
  ) {}

  /**
   * Counts a request of a session or of an API key.
   *
   * @param limit - the limit of the route.
   * @param callerId - the id of the session or of the key, once it is known to be genuine: what a stranger only claims to
   *   be must not use up another's limit.
   * @throws {RequestRefusedException} 429 with `Retry-After` when the limit is reached.
   */
  async countCaller(limit: RouteLimit, callerId: string): Promise<void> {
    await this.count(requestRates[limit], [limit, callerId]);
  }

  /**
   * Counts a request that nobody has to sign in for.
   *
   * @param limit - the limit of the route.
   * @param clientAddress - the client's IP address.
   * @throws {RequestRefusedException} 429 with `Retry-After` when the limit is reached.
   */
  async countAddress(limit: RouteLimit, clientAddress: string): Promise<void> {
    await this.count(requestRates[limit], [limit, toAddressBlock(clientAddress)]);
  }

  /**
   * Counts a try to sign in to one account. The sign-in method calls it as soon as it knows which account is meant; the
   * route's own limit for the address counts beside it.
   *
   * @param account - what names the account, such as the email address somebody typed. Give it in one spelling, or each
   *   spelling counts for itself.
   * @param clientAddress - the client's IP address.
   * @throws {RequestRefusedException} 429 with `Retry-After` when the limit is reached.
   * @remarks
   * The tries are counted for the account and the address together. One count for the account alone would let any stranger
   * who knows an email address lock its owner out, five requests at a time.
   */
  async countAccountSignIn(account: string, clientAddress: string): Promise<void> {
    await this.count(accountSignInRate, ['account', account, toAddressBlock(clientAddress)]);
  }

  /**
   * Counts a mail with a sign-in link, for the mailbox, whoever asks for it. A browser in which the person has signed in before has
   * some mails of its own, which nobody else can use up.
   *
   * @param memberId - the person it goes to, `member.id`.
   * @param knownBrowser - the browser, as `KnownBrowserService.readSecret` gives it; `null` for any other.
   * @returns whether it may go out. Do not show a no to whoever asked: it tells that the address is known.
   */
  async countSignInMail(memberId: string, knownBrowser: string | null): Promise<boolean> {
    const hasOwnMail =
      knownBrowser !== null &&
      (await this.isWithinRate(knownBrowserMailRate, ['knownBrowserMail', memberId, knownBrowser]));
    return hasOwnMail || this.isWithinRate(signInMailRate, ['signInMail', memberId]);
  }

  /**
   * Counts a report to the host that a mailbox has had all its mails.
   *
   * @param memberId - the person whose mailbox it is, `member.id`.
   * @returns whether it is the first in an hour, so that a flood does not fill the log.
   */
  async countFullMailboxReport(memberId: string): Promise<boolean> {
    return this.isWithinRate(fullMailboxReportRate, ['fullMailbox', memberId]);
  }

  /**
   * Counts one more of anything.
   *
   * @param rate - the limit.
   * @param bucketParts - what names the count.
   * @returns whether it is within the limit.
   */
  async isWithinRate(
    { maxRequests, windowMs }: IRequestRate,
    bucketParts: readonly string[],
  ): Promise<boolean> {
    const bucket = await toRateBucket(bucketParts);
    const nowMs = this.clock.now().getTime();
    const [countedRequests] = await this.store.outsideWrites.write([
      {
        sql: countStatement,
        values: [bucket, nowMs, nowMs - windowMs, nowMs + windowMs, maxRequests],
      },
    ]);
    return countedRequests === 1;
  }

  /**
   * Counts one more of anything, or refuses it.
   *
   * @param rate - the limit.
   * @param bucketParts - what names the count.
   * @throws {RequestRefusedException} 429 with `Retry-After` when the limit is reached.
   */
  async count(rate: IRequestRate, bucketParts: readonly string[]): Promise<void> {
    if (await this.isWithinRate(rate, bucketParts)) {
      return;
    }
    const bucket = await toRateBucket(bucketParts);
    const { windowMs } = rate;
    const nowMs = this.clock.now().getTime();
    const [row] = await this.store.reader.readAll<IRateWindowRow>({
      sql: 'SELECT windowStart FROM rateCount WHERE bucket = ?1',
      values: [bucket],
    });
    const waitMs = (row?.windowStart ?? nowMs) + windowMs - nowMs;
    const waitSeconds = Math.max(1, Math.ceil(waitMs / 1000));
    throw new RequestRefusedException(429, new Map([['Retry-After', String(waitSeconds)]]));
  }
}
