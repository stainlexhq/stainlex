import { logLine } from '@stainlex/status';

import { requestRates } from '../constants/request-rates.constant.js';
import { signUpDayBucket, signUpRates } from '../constants/sign-up-rates.constant.js';
import { subscriberWords } from '../constants/subscriber-words.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IRequestRate } from '../interfaces/i-request-rate.js';
import type { ISignUpLimitParts } from '../interfaces/i-sign-up-limit-parts.js';
import { toAddressBlock } from './address-block.function.js';
import { formatMoment } from './format-moment.function.js';

/** A count for the whole page, and what the team hears when it is full. */
interface IPageCount {
  bucketParts: readonly string[];
  rate: IRequestRate;
  reportBucket: string;
  reportRate: IRequestRate;
  alert: (typeof subscriberWords)['pauseAlert'];
}

/** The ways to become a subscriber that are counted for the whole page in an hour, each by itself. */
const hourCounts = {
  signUp: {
    ...{ bucketParts: ['signUpPage'], rate: signUpRates.page, alert: subscriberWords.pauseAlert },
    ...{ reportBucket: 'signUpPauseReport', reportRate: signUpRates.pauseReport },
  },
  invite: {
    ...{
      bucketParts: ['invitePage'],
      rate: signUpRates.invites,
      alert: subscriberWords.invitePauseAlert,
    },
    ...{ reportBucket: 'invitePauseReport', reportRate: signUpRates.pauseReport },
  },
} as const satisfies Readonly<Record<string, IPageCount>>;

/**
 * Keeps anybody from having us write to thousands of strangers (F50, design part 2 §10.1). The limit for one address is with
 * `AddressMailLimitService`.
 *
 * @remarks
 * The limit for the whole page may show in an answer, since it says nothing of any address. The one for an address never may:
 * a no would tell that somebody asked before.
 */
export class SignUpLimitService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: ISignUpLimitParts) {}

  /**
   * Counts a form that has a mail sent, for the network it comes from. Ask once the form is known to be a whole one.
   *
   * @param form - which one. Each has a count of its own, so that whoever cannot sign up any more can still have their link sent.
   * @param clientAddress - the client's IP address.
   * @throws {RequestRefusedException} 429 with `Retry-After` when the limit is reached.
   * @remarks
   * A form with a mistyped address is not counted, or ten slips would lock a whole office out. It needs no other bound: it sends
   * no mail and writes nothing, so it costs less than counting it would.
   */
  async countForm(form: 'signUp' | 'manageLink', clientAddress: string): Promise<void> {
    await this.parts.rateLimits.count(requestRates[RouteLimit.signUp], [
      form,
      toAddressBlock(clientAddress),
    ]);
  }

  /**
   * Counts a sign-up on the page, whoever it is for, in its hour and its day, and tells the team when there are too many. Ask
   * before the answer.
   *
   * @param dayRate - how many the page takes in a day, as `toSignUpDayRate` says.
   * @throws {RequestRefusedException} 429 with `Retry-After` while sign-up is paused.
   */
  async countSignUp(dayRate: IRequestRate): Promise<void> {
    await this.countForPage(hourCounts.signUp);
    await this.countForPage({
      ...{ bucketParts: signUpDayBucket, rate: dayRate, alert: subscriberWords.dayPauseAlert },
      ...{ reportBucket: 'signUpDayPauseReport', reportRate: signUpRates.dayPauseReport },
    });
  }

  /**
   * Counts somebody whom the API asks to confirm, and tells the team when there are too many: a key may have leaked.
   *
   * @throws {RequestRefusedException} 429 with `Retry-After` while nobody can be added by the API. The form on the page goes on.
   */
  async countInvite(): Promise<void> {
    await this.countForPage(hourCounts.invite);
  }

  private async countForPage(pageCount: IPageCount): Promise<void> {
    try {
      await this.parts.rateLimits.count(pageCount.rate, pageCount.bucketParts);
    } catch (error) {
      if (error instanceof RequestRefusedException) {
        const waitSeconds = Number(error.headers.get('Retry-After'));
        this.parts.runAfterAnswer(() => this.reportPause(pageCount, waitSeconds));
      }
      throw error;
    }
  }

  /** Tells the team once for each pause, in the log too. It never rejects: nobody waits for it. */
  private async reportPause(
    { alert, rate, reportBucket, reportRate }: IPageCount,
    waitSeconds: number,
  ): Promise<void> {
    const { alerts, clock, rateLimits, reportFailure } = this.parts;
    const { maxRequests, windowMs } = rate;
    // Without the database the message may come twice, which is better than never.
    const isFirst = await rateLimits.isWithinRate(reportRate, [reportBucket]).catch(() => true);
    if (!isFirst) return;
    const until = formatMoment(clock.now().getTime() + waitSeconds * 1_000);
    const hours = windowMs / 3_600_000;
    reportFailure(
      logLine`${alert.title} until ${until}: ${maxRequests} in ${hours === 1 ? 'an hour' : `${String(hours)} hours`}`,
    );
    const { text, title } = alert;
    await alerts.tell({ title, text: text(maxRequests, until), link: null });
  }
}
