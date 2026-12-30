import { logLine, type NoticeKind } from '@stainlex/status';

import { requestRates } from '../constants/request-rates.constant.js';
import { signUpRates } from '../constants/sign-up-rates.constant.js';
import { subscriberWords } from '../constants/subscriber-words.constant.js';
import { RouteLimit } from '../enums/route-limit.enum.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { ISignUpLimitParts } from '../interfaces/i-sign-up-limit-parts.js';
import { toAddressBlock } from './address-block.function.js';
import { formatMoment } from './format-moment.function.js';

/**
 * Keeps anybody from having us write to thousands of strangers, or to one again and again (F50, design part 2 §10.1).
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
    try {
      await this.parts.rateLimits.count(signUpRates.page, ['signUpPage']);
    } catch (error) {
      if (error instanceof RequestRefusedException) {
        const waitSeconds = Number(error.headers.get('Retry-After'));
        this.parts.runAfterAnswer(() => this.reportPause(waitSeconds));
      }
      throw error;
    }
  }

  /**
   * Counts a mail to an address that somebody typed. Ask after the answer, and do not show a no.
   *
   * @param kind - what the mail is. The links to confirm and to change count apart, so that whoever has just confirmed can still
   *   change their choice; a stranger can cause only one of the two.
   * @param addressHash - the keyed hash of the address.
   * @returns whether it may go out.
   */
  async hasRoomForMail(kind: NoticeKind, addressHash: string): Promise<boolean> {
    const { rateLimits } = this.parts;
    const { mailGap, mailOfTheDay, mailsADay } = signUpRates;
    if (!(await rateLimits.isWithinRate(mailGap, ['mailGap', kind, addressHash]))) return false;
    for (let place = 1; place <= mailsADay; place += 1) {
      const bucketParts = ['mailOfTheDay', kind, addressHash, String(place)];
      if (await rateLimits.isWithinRate(mailOfTheDay, bucketParts)) return true;
    }
    return false;
  }

  /** Tells the team once an hour, in the log too. It never rejects: nobody waits for it. */
  private async reportPause(waitSeconds: number): Promise<void> {
    const { alerts, clock, rateLimits, reportFailure } = this.parts;
    const { maxRequests } = signUpRates.page;
    // Without the database the message may come twice, which is better than never.
    const isFirst = await rateLimits
      .isWithinRate(signUpRates.pauseReport, ['signUpPauseReport'])
      .catch(() => true);
    if (!isFirst) return;
    const until = formatMoment(clock.now().getTime() + waitSeconds * 1_000);
    reportFailure(
      logLine`Sign-up for status updates is paused until ${until}: ${maxRequests} in an hour`,
    );
    const { text, title } = subscriberWords.pauseAlert;
    await alerts.tell({ title, text: text(maxRequests, until), link: null });
  }
}
