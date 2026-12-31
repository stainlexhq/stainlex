import {
  ChangeTargetKind,
  createStatusId,
  type IContentRequest,
  type IStatusStatement,
  type ISubscriberConsent,
  SubscriberChannel,
  SubscriberState,
} from '@stainlex/status';

import { apiSubscriberWords as words } from '../constants/api-subscriber-words.constant.js';
import { signUpRates } from '../constants/sign-up-rates.constant.js';
import { subscriberActions } from '../constants/subscriber-actions.constant.js';
import { subscriberWords } from '../constants/subscriber-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { IKnownAddress } from '../interfaces/i-known-address.js';
import type { ISignUpWish } from '../interfaces/i-sign-up-wish.js';
import type { ISubscriberInviteParts } from '../interfaces/i-subscriber-invite-parts.js';
import { createApiRefusal } from './api-refusal.function.js';
import { hashText } from './hash-text.function.js';
import { toWishStatements } from './subscriber-wish.function.js';

/** The one subscriber of an address, as far as an invitation has to know them. */
interface IPresentRow {
  id: string;
  state: SubscriberState;
}

/**
 * Adds a subscriber for a key of the API, and asks the person of the address to confirm it (F50, SP-173, design part 2 §10.1).
 *
 * @remarks
 * Nobody is written to without their own yes, whatever a script says of them. So the new row is `unconfirmed`, and somebody who
 * has left, or whom the team deleted, is not even asked: only they can come back, by the form on the page.
 */
export class SubscriberInviteService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: ISubscriberInviteParts) {}

  /**
   * Adds the subscriber and the mail that asks, in one batch with the row in the change log.
   *
   * @param request - who adds them.
   * @param wish - the address, and what they are to hear of.
   * @returns the id of the subscriber; for a call that is repeated, that of the first time.
   * @throws {RequestRefusedException} 422 while no mail goes out, and for an address that has confirmed or has left; 429 for one
   *   that was asked a short while ago, and while the API has asked too many.
   * @throws {ChangeIdReusedException} when an earlier call with the same id was for somebody else or something else.
   */
  async invite({ change }: IContentRequest, wish: ISignUpWish): Promise<string> {
    const { linkMails, random, store } = this.parts;
    const newId = createStatusId(random);
    const known = await linkMails.findAddress(wish.address);
    if (known === null) throw createApiRefusal(422, words.mailOff);
    // A repeated call writes nothing: the log answers with whom the first one added.
    const [id, statements] = (await this.isMade(change.id))
      ? [newId, []]
      : await this.buildInvitation(known, wish, newId);
    // The log tells by it whether a repeated call is for the same person, and nobody can read from it who that is.
    const wishHash = await hashText(
      JSON.stringify([change.id, known.addressHash, [...wish.componentIds].sort()]),
    );
    const { target } = await store.outsideWrites.writeLogged(
      {
        ...{ ...change, action: subscriberActions.invite },
        writtenTexts: [{ name: 'wishHash', text: wishHash }],
        target: { kind: ChangeTargetKind.subscriber, id, isNew: true },
      },
      statements,
    );
    return target.id;
  }

  /** @returns whether a change with this id was made before. */
  private async isMade(changeId: string): Promise<boolean> {
    const rows = await this.parts.store.reader.readAll<object>({
      sql: 'SELECT 1 FROM change WHERE id = ?1',
      values: [changeId],
    });
    return rows.length > 0;
  }

  /** @returns the subscriber and the statements that ask them; rejects when they may not be asked now. */
  private async buildInvitation(
    known: IKnownAddress,
    wish: ISignUpWish,
    newId: string,
  ): Promise<[string, IStatusStatement[]]> {
    const { linkMails, secretSource, sendSwitch } = this.parts;
    const isMailOn = sendSwitch !== null && (await sendSwitch.isOn());
    if (!isMailOn) throw createApiRefusal(422, words.mailOff);
    const present = await this.findPresent(known.addressHash);
    await this.countInvite();
    const mail = await linkMails.buildMail(known);
    if (mail.length === 0) {
      const waitSeconds = String(signUpRates.mailGap.windowMs / 1_000);
      throw createApiRefusal(429, words.askedBefore, new Map([['Retry-After', waitSeconds]]));
    }
    const id = present?.id ?? newId;
    const seed = { id, linkToken: secretSource.createSecret(), consent: this.createConsent() };
    return [id, [...toWishStatements(known, wish, seed), ...mail]];
  }

  /** Counts the invitation; rejects with words for a script when there were too many. */
  private async countInvite(): Promise<void> {
    try {
      await this.parts.limits.countInvite();
    } catch (error) {
      if (!(error instanceof RequestRefusedException)) throw error;
      throw createApiRefusal(429, words.tooMany(signUpRates.invites.maxRequests), error.headers);
    }
  }

  /** @returns who waits for a yes at this address; `null` for nobody; rejects for somebody who must not be asked. */
  private async findPresent(addressHash: string): Promise<IPresentRow | null> {
    const { reader } = this.parts.store;
    const [[present], left] = await Promise.all([
      reader.readAll<IPresentRow>({
        sql: 'SELECT id, state FROM subscriber WHERE channel = ?1 AND addressHash = ?2',
        values: [SubscriberChannel.email, addressHash],
      }),
      reader.readAll<object>({
        sql: 'SELECT 1 FROM suppression WHERE addressHash = ?1',
        values: [addressHash],
      }),
    ]);
    if (present !== undefined && present.state !== SubscriberState.unconfirmed) {
      throw createApiRefusal(422, words.present(present.id));
    }
    if (left.length > 0) throw createApiRefusal(422, words.left);
    return present ?? null;
  }

  /** @returns where they were asked for. Their own yes adds when, and to which words. */
  private createConsent(): ISubscriberConsent {
    return {
      at: this.parts.clock.now().getTime(),
      text: words.unconfirmed,
      source: subscriberWords.apiSource,
    };
  }
}
