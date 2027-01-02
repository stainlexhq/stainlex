import {
  createStatusId,
  DeliveryState,
  hashSubscriberAddress,
  type IStatusStatement,
  logLine,
  NoticeKind,
  NoticeSubjectKind,
  SubscriberChannel,
  SubscriberState,
} from '@stainlex/status';

import type { IKnownAddress } from '../interfaces/i-known-address.js';
import type { ILinkMailParts } from '../interfaces/i-link-mail-parts.js';
import { describeError } from './describe-failure.function.js';
import { toCountedMailbox } from './subscriber-address.function.js';

/** What the hash of an address needs of the page. */
interface IHashingPageRow {
  id: string;
  suppressionKey: string;
}

/**
 * Queues the mails that give a person the link to their own subscription (F50, design part 2 §10.1): to confirm it, or, once they
 * have, to change or end it.
 *
 * @remarks
 * Whoever types an address gets nothing: the link goes to the address. Run all of this after the answer has left, because its
 * time depends on whether the address is known.
 */
export class LinkMailService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: ILinkMailParts) {}

  /**
   * Looks an address up.
   *
   * @param address - the address, in the one spelling the database has.
   * @returns what is known of it; `null` before the set-up, when there is no page.
   */
  async findAddress(address: string): Promise<IKnownAddress | null> {
    const { reader } = this.parts.store;
    const [page] = await reader.readAll<IHashingPageRow>({
      sql: 'SELECT id, suppressionKey FROM page ORDER BY id LIMIT 1',
      values: [],
    });
    if (page === undefined) return null;
    const [addressHash, mailboxHash] = await Promise.all([
      hashSubscriberAddress(page.suppressionKey, address),
      hashSubscriberAddress(page.suppressionKey, toCountedMailbox(address)),
    ]);
    const [person] = await reader.readAll<Pick<IKnownAddress, 'state'>>({
      sql: `SELECT state FROM subscriber
        WHERE pageId = ?1 AND channel = '${SubscriberChannel.email}' AND addressHash = ?2`,
      values: [page.id, addressHash],
    });
    return { pageId: page.id, addressHash, mailboxHash, state: person?.state ?? null };
  }

  /**
   * Sends the link to a subscription, if the address has one that is confirmed. It never rejects: nobody waits for it, so what
   * goes wrong is reported.
   *
   * @param address - the address that somebody typed.
   */
  async sendManageLink(address: string): Promise<void> {
    try {
      const known = await this.findAddress(address);
      if (known?.state !== SubscriberState.active) return;
      await this.queueMail(known);
    } catch (error) {
      this.parts.reportFailure(
        logLine`A link to change emails was not sent: ${describeError(error)}`,
      );
    }
  }

  /**
   * Queues the mail for an address that is known, unless it has had enough of them.
   *
   * @param known - the address.
   */
  async queueMail(known: IKnownAddress): Promise<void> {
    const statements = await this.buildMail(known);
    if (statements.length > 0) await this.parts.store.outsideWrites.write(statements);
  }

  /**
   * Builds the statements that queue the mail for an address: a notice with its one delivery. While one of its kind still waits
   * there is no second.
   * It counts the mail for the limits of the address.
   *
   * @param known - the address. One that has confirmed gets the link to change; any other the link to confirm.
   * @returns the statements, for the batch that writes the subscriber; none when the address has had enough for now.
   */
  async buildMail({
    addressHash,
    mailboxHash,
    pageId,
    state,
  }: IKnownAddress): Promise<IStatusStatement[]> {
    const { clock, limits, random } = this.parts;
    const isActive = state === SubscriberState.active;
    const kind = isActive ? NoticeKind.manage : NoticeKind.confirm;
    if (!(await limits.hasRoomForMail(kind, mailboxHash))) return [];
    const noticeId = createStatusId(random);
    return [
      {
        sql: `INSERT INTO notice
            (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt, fannedOutAt)
          SELECT ?3, ?1, '${NoticeSubjectKind.subscriber}', person.id, '${kind}', ?3, 1, '{}', ?4, ?4
          FROM subscriber AS person
          WHERE pageId = ?1 AND channel = '${SubscriberChannel.email}' AND addressHash = ?2
            AND state ${isActive ? '=' : '<>'} '${SubscriberState.active}'
            AND NOT EXISTS (SELECT 1 FROM delivery JOIN notice AS earlier ON earlier.id = noticeId
              WHERE subscriberId = person.id AND delivery.state = '${DeliveryState.waiting}'
                AND earlier.kind = '${kind}')`,
        values: [pageId, addressHash, noticeId, clock.now().getTime()],
      },
      {
        sql: `INSERT INTO delivery (noticeId, subscriberId, state, dueAt)
          SELECT id, subjectId, '${DeliveryState.waiting}', createdAt FROM notice WHERE id = ?1`,
        values: [noticeId],
      },
    ];
  }
}
