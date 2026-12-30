import {
  createStatusId,
  type IStatusStatement,
  logLine,
  pageWords,
  signUpFormParts,
  SubscriberChannel,
  SubscriberState,
} from '@stainlex/status';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import type { IKnownAddress } from '../interfaces/i-known-address.js';
import type { ISignUpParts } from '../interfaces/i-sign-up-parts.js';
import type { ISignUpWish } from '../interfaces/i-sign-up-wish.js';
import { describeError } from './describe-failure.function.js';
import { toSubscriberAddress } from './subscriber-address.function.js';

/** The person of an address, while they have never confirmed: after that nothing that a stranger types changes anything. */
const openSubscriber = `SELECT id FROM subscriber
  WHERE pageId = ?1 AND channel = '${SubscriberChannel.email}' AND addressHash = ?2
    AND state = '${SubscriberState.unconfirmed}'`;

/**
 * Takes the wish for emails, and asks the person of the address to confirm it (F50, design part 2 §10.1).
 *
 * @remarks
 * Whoever signs up learns nothing about an address. What can be refused is refused by the form alone, in {@link readWish}. All
 * that depends on the address is in {@link keep}, which runs after the answer has left, so its time tells nothing either.
 */
export class SignUpService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: ISignUpParts) {}

  /**
   * Reads the form. It looks at the page's components, and never at its subscribers.
   *
   * @param form - what was sent.
   * @returns the wish; `null` when the address is none, or no component on the page was chosen.
   */
  async readWish(form: FormData): Promise<ISignUpWish | null> {
    const typed = form.get(signUpFormParts.addressField);
    const address = typeof typed === 'string' ? toSubscriberAddress(typed) : null;
    if (address === null) return null;
    const choice = await this.parts.choices.readChoice(form);
    return choice === null ? null : { address, ...choice };
  }

  /**
   * Finds the forms of programs, which fill every field.
   *
   * @param form - what was sent.
   * @returns whether the field is filled that no person sees. A page of before the field existed has none, which is fine.
   */
  isFromProgram(form: FormData): boolean {
    return (form.get(signUpFormParts.trapField) ?? '') !== '';
  }

  /**
   * Keeps a wish, with the mail that asks to confirm it. Run it after the answer. It never rejects: nobody waits for it, so
   * what goes wrong is reported.
   *
   * @param wish - the wish.
   */
  async keep(wish: ISignUpWish): Promise<void> {
    try {
      await this.write(wish);
    } catch (error) {
      this.parts.reportFailure(logLine`A sign-up for emails was lost: ${describeError(error)}`);
    }
  }

  /**
   * Writes the subscriber, their choice and the mail, all or none. For somebody who has ever confirmed there is only the mail,
   * by which they can change their choice themselves; so too when their address refused mail since. An address that has had its mails gets no more, but the newest choice counts.
   */
  private async write(wish: ISignUpWish): Promise<void> {
    const { linkMails, store } = this.parts;
    const known = await linkMails.findAddress(wish.address);
    if (known === null) return;
    const isNew = known.state === null || known.state === SubscriberState.unconfirmed;
    if (!isNew) return linkMails.queueMail(known);
    const mail = await linkMails.buildMail(known);
    await store.outsideWrites.write([...this.toWishStatements(known, wish), ...mail]);
  }

  /** @returns the statements that keep who wants to hear of what. */
  private toWishStatements(
    { addressHash, pageId }: IKnownAddress,
    wish: ISignUpWish,
  ): IStatusStatement[] {
    return [
      this.toSubscriberStatement(pageId, addressHash, wish),
      {
        sql: `DELETE FROM subscriberComponent WHERE subscriberId IN (${openSubscriber})`,
        values: [pageId, addressHash],
      },
      {
        sql: `INSERT INTO subscriberComponent (subscriberId, componentId)
          SELECT person.id, component.id FROM (${openSubscriber}) AS person, component
          WHERE component.id IN (SELECT value FROM json_each(?3))`,
        values: [pageId, addressHash, JSON.stringify(wish.componentIds)],
      },
    ];
  }

  /**
   * @returns the statement that makes the subscriber. Asked again, the same row starts anew: the last choice counts, and its
   *   token stays, so that the link of an earlier mail goes on working.
   */
  private toSubscriberStatement(
    pageId: string,
    addressHash: string,
    { address, isWholePage }: ISignUpWish,
  ): IStatusStatement {
    const { clock, publicUrl, random, secretSource } = this.parts;
    const nowMs = clock.now().getTime();
    const consent = {
      at: nowMs,
      text: pageWords.signUp.promise,
      source: subscriberWords.formSource(publicUrl),
    };
    return {
      sql: `INSERT INTO subscriber
          (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
        VALUES (?1, ?2, '${SubscriberChannel.email}', ?3, ?4, '${SubscriberState.unconfirmed}', ?5, ?6, ?7, ?8)
        ON CONFLICT (pageId, channel, addressHash) DO UPDATE SET
          isWholePage = excluded.isWholePage, createdAt = excluded.createdAt, consentJson = excluded.consentJson
        WHERE state = '${SubscriberState.unconfirmed}'`,
      values: [
        ...[createStatusId(random), pageId, address, addressHash, isWholePage ? 1 : 0],
        ...[secretSource.createSecret(), nowMs, JSON.stringify(consent)],
      ],
    };
  }
}
