import {
  createStatusId,
  DeliveryState,
  hashSubscriberAddress,
  type IStatusStatement,
  logLine,
  NoticeKind,
  NoticeSubjectKind,
  pageWords,
  signUpFormParts,
  SubscriberChannel,
  SubscriberState,
} from '@stainlex/status';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import type { ISignUpParts } from '../interfaces/i-sign-up-parts.js';
import type { ISignUpWish } from '../interfaces/i-sign-up-wish.js';
import { describeError } from './describe-failure.function.js';
import { toSubscriberAddress } from './subscriber-address.function.js';

/** What a sign-up needs of the page. */
interface ISignUpPageRow {
  id: string;
  suppressionKey: string;
}

/** The person of an address, unless they have confirmed: then nothing that a stranger types changes anything. */
const openSubscriber = `SELECT id FROM subscriber
  WHERE pageId = ?1 AND channel = '${SubscriberChannel.email}' AND addressHash = ?2
    AND state <> '${SubscriberState.active}'`;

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
    const { addressField, componentField, scopeField, someComponents, wholePage } = signUpFormParts;
    const typed = form.get(addressField);
    const address = typeof typed === 'string' ? toSubscriberAddress(typed) : null;
    if (address === null) return null;
    const scope = form.get(scopeField);
    if (scope === wholePage) return { address, isWholePage: true, componentIds: [] };
    if (scope !== someComponents) return null;
    const chosenIds = form.getAll(componentField).filter((id) => typeof id === 'string');
    const componentIds = await this.listOnPage(chosenIds);
    return componentIds.length === 0 ? null : { address, isWholePage: false, componentIds };
  }

  /**
   * Keeps a wish, with the mail that asks to confirm it. Run it after the answer. It never rejects: nobody waits for it, so
   * what goes wrong is reported.
   *
   * @param wish - the wish.
   */
  async keep(wish: ISignUpWish): Promise<void> {
    try {
      // The limits for one address and for the whole page (task 1788) go here: the answer has left, so a no cannot show in it.
      await this.write(wish);
    } catch (error) {
      this.parts.reportFailure(logLine`A sign-up for emails was lost: ${describeError(error)}`);
    }
  }

  /** @returns those of the ids that are components on the page now. */
  private async listOnPage(ids: readonly string[]): Promise<string[]> {
    const rows = await this.parts.store.reader.readAll<Pick<ISignUpPageRow, 'id'>>({
      sql: `SELECT id FROM component
        WHERE archivedAt IS NULL AND id IN (SELECT value FROM json_each(?1)) ORDER BY id`,
      values: [JSON.stringify(ids)],
    });
    return rows.map(({ id }) => id);
  }

  /** Writes the subscriber, their choice and the mail, all or none. Before the set-up there is no page, and nothing to do. */
  private async write(wish: ISignUpWish): Promise<void> {
    const { clock, store } = this.parts;
    const [page] = await store.reader.readAll<ISignUpPageRow>({
      sql: 'SELECT id, suppressionKey FROM page ORDER BY id LIMIT 1',
      values: [],
    });
    if (page === undefined) return;
    const nowMs = clock.now().getTime();
    const addressHash = await hashSubscriberAddress(page.suppressionKey, wish.address);
    await store.outsideWrites.write([
      this.toSubscriberStatement(page.id, addressHash, wish, nowMs),
      {
        sql: `DELETE FROM subscriberComponent WHERE subscriberId IN (${openSubscriber})`,
        values: [page.id, addressHash],
      },
      {
        sql: `INSERT INTO subscriberComponent (subscriberId, componentId)
          SELECT person.id, component.id FROM (${openSubscriber}) AS person, component
          WHERE component.id IN (SELECT value FROM json_each(?3))`,
        values: [page.id, addressHash, JSON.stringify(wish.componentIds)],
      },
      ...this.toMailStatements(page.id, addressHash, nowMs),
    ]);
  }

  /**
   * @returns the statement that makes the subscriber. Asked again, the same row starts anew: the last choice counts, and its
   *   token stays, so that the link of an earlier mail goes on working.
   */
  private toSubscriberStatement(
    pageId: string,
    addressHash: string,
    { address, isWholePage }: ISignUpWish,
    nowMs: number,
  ): IStatusStatement {
    const { publicUrl, random, secretSource } = this.parts;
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
        WHERE state <> '${SubscriberState.active}'`,
      values: [
        ...[createStatusId(random), pageId, address, addressHash, isWholePage ? 1 : 0],
        ...[secretSource.createSecret(), nowMs, JSON.stringify(consent)],
      ],
    };
  }

  /** @returns the statements that queue the mail, a notice with its one delivery; while one still waits there is no second. */
  private toMailStatements(pageId: string, addressHash: string, nowMs: number): IStatusStatement[] {
    const noticeId = createStatusId(this.parts.random);
    return [
      {
        sql: `INSERT INTO notice
            (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt, fannedOutAt)
          SELECT ?3, ?1, '${NoticeSubjectKind.subscriber}', id, '${NoticeKind.confirm}', ?3, 1, '{}', ?4, ?4
          FROM (${openSubscriber}) AS person
          WHERE NOT EXISTS (SELECT 1 FROM delivery
            WHERE subscriberId = person.id AND state = '${DeliveryState.waiting}')`,
        values: [pageId, addressHash, noticeId, nowMs],
      },
      {
        sql: `INSERT INTO delivery (noticeId, subscriberId, state, dueAt)
          SELECT id, subjectId, '${DeliveryState.waiting}', createdAt FROM notice WHERE id = ?1`,
        values: [noticeId],
      },
    ];
  }
}
