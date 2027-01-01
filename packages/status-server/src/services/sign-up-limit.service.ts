import { logLine } from '@stainlex/status';

import { requestRates } from '../constants/request-rates.constant.js';
import { signUpRates } from '../constants/sign-up-rates.constant.js';
import { subscriberWords } from '../constants/subscriber-words.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { ISignUpLimitParts } from '../interfaces/i-sign-up-limit-parts.js';
import { toAddressBlock } from './address-block.function.js';
import { formatMoment } from './format-moment.function.js';

/** The ways to become a subscriber that are counted for the whole page, each by itself. */
const pageCounts = {
  signUp: {
    ...{ bucket: 'signUpPage', rate: signUpRates.page },
    ...{ reportBucket: 'signUpPauseReport', alert: subscriberWords.pauseAlert },
  },
  invite: {
    ...{ bucket: 'invitePage', rate: signUpRates.invites },
    ...{ reportBucket: 'invitePauseReport', alert: subscriberWords.invitePauseAlert },
  },
} as const;

type PageWay = keyof typeof pageCounts;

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
   * Counts a sign-up on the page, whoever it is for, and tells the team when there are too many. Ask before the answer.
   *
   * @throws {RequestRefusedException} 429 with `Retry-After` while sign-up is paused.
   */
  async countSignUp(): Promise<void> {
    await this.countForPage('signUp');
  }

  /**
   * Counts somebody whom the API asks to confirm, and tells the team when there are too many: a key may have leaked.
   *
   * @throws {RequestRefusedException} 429 with `Retry-After` while nobody can be added by the API. The form on the page goes on.
   */
  async countInvite(): Promise<void> {
    await this.countForPage('invite');
  }

  private async countForPage(way: PageWay): Promise<void> {
    const { bucket, rate } = pageCounts[way];
    try {
      await this.parts.rateLimits.count(rate, [bucket]);
    } catch (error) {
      if (error instanceof RequestRefusedException) {
        const waitSeconds = Number(error.headers.get('Retry-After'));
        this.parts.runAfterAnswer(() => this.reportPause(way, waitSeconds));
      }
      throw error;
    }
  }

  /** Tells the team once an hour, in the log too. It never rejects: nobody waits for it. */
  private async reportPause(way: PageWay, waitSeconds: number): Promise<void> {
    const { alerts, clock, rateLimits, reportFailure } = this.parts;
    const { alert, rate, reportBucket } = pageCounts[way];
    const { maxRequests } = rate;
    // Without the database the message may come twice, which is better than never.
    const isFirst = await rateLimits
      .isWithinRate(signUpRates.pauseReport, [reportBucket])
      .catch(() => true);
    if (!isFirst) return;
    const until = formatMoment(clock.now().getTime() + waitSeconds * 1_000);
    reportFailure(logLine`${alert.title} until ${until}: ${maxRequests} in an hour`);
    const { text, title } = alert;
    await alerts.tell({ title, text: text(maxRequests, until), link: null });
  }
}
