import {
  type IStatusMail,
  type IStatusReader,
  NoticeKind,
  pageWords,
  type PublicEventState,
  toLeaveHeaders,
} from '@stainlex/status';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import type { IClaimedDelivery } from '../interfaces/i-claimed-delivery.js';

/** A message with its person and its page. */
interface IDeliveryMailRow {
  kind: NoticeKind;
  occasion: string;
  subjectId: string;
  address: string;
  linkToken: string;
  pageName: string;
}

/** One update of the incident a message is about. */
interface IMailUpdateRow {
  title: string;
  state: PublicEventState;
  body: string;
  isNews: 0 | 1;
}

/**
 * Writes the email for one person (F50, design part 2 §10.2): plain text, and no more than is needed. Task 1792 puts the real
 * one in its place.
 *
 * @remarks
 * It reads everything at the moment of sending, so that a correction made while the queue is worked off is in it. A kind that
 * gets a text here must also join the kinds that `DeliveryLeaseService` lets go.
 */
export class DeliveryMailService {
  private readonly messageHost: string;

  /**
   * @param reader - reads the database.
   * @param publicUrl - the page.
   * @param subscriberUrl - where the links of a person lead.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly publicUrl: string,
    private readonly subscriberUrl: string,
  ) {
    this.messageHost = new URL(subscriberUrl).hostname;
  }

  /**
   * Writes a message as it is right now.
   *
   * @param claimed - the message.
   * @returns the email, with the same `Message-ID` each time; `null` when nothing is left to say.
   */
  async write({ noticeId, subscriberId }: IClaimedDelivery): Promise<IStatusMail | null> {
    const [row] = await this.reader.readAll<IDeliveryMailRow>({
      sql: `SELECT kind, occasion, subjectId, address, linkToken, page.name AS pageName
  FROM notice JOIN subscriber ON subscriber.id = ?2 JOIN page ON page.id = notice.pageId WHERE notice.id = ?1`,
      values: [noticeId, subscriberId],
    });
    if (row === undefined) return null;
    const texts =
      row.kind === NoticeKind.update ? await this.writeUpdate(row) : this.writeLink(row);
    if (texts === null) return null;
    const messageId = `${noticeId}.${subscriberId}@${this.messageHost}`;
    // Whoever is still to confirm has nothing to leave.
    const headers = toLeaveHeaders(this.subscriberUrl, row.linkToken);
    const isSubscribed = row.kind !== NoticeKind.confirm;
    return { to: row.address, messageId, ...texts, ...(isSubscribed ? { headers } : {}) };
  }

  /**
   * Gives a person their own link, to confirm or to change. Nothing in it comes from whoever typed the address, so nobody can
   * send words of their own with it.
   */
  private writeLink({
    kind,
    linkToken,
    pageName,
  }: IDeliveryMailRow): Pick<IStatusMail, 'subject' | 'text'> {
    const words = kind === NoticeKind.manage ? subscriberWords.manageMail : subscriberWords.mail;
    const name = pageName.replace(/\s+/g, ' ');
    const link = new URL(`/${kind}/${linkToken}`, this.subscriberUrl).href;
    return {
      subject: words.subject(name),
      text: `${[words.request(name), link, words.notYou].join('\n\n')}\n`,
    };
  }

  /** Tells of an update, with every other one that is on the page below it: some of them this person was not sent. */
  private async writeUpdate({
    occasion,
    pageName,
    subjectId,
  }: IDeliveryMailRow): Promise<Pick<IStatusMail, 'subject' | 'text'> | null> {
    const updates = await this.reader.readAll<IMailUpdateRow>({
      sql: `SELECT incident.name AS title, incidentUpdate.state, body, incidentUpdate.id = ?2 AS isNews
  FROM incidentUpdate JOIN incident ON incident.id = incidentId WHERE incidentId = ?1 AND isPublic = 1
  ORDER BY isNews DESC, displayAt DESC, incidentUpdate.rowid DESC`,
      values: [subjectId, occasion],
    });
    const [news] = updates;
    if (news?.isNews !== 1) return null;
    const paragraphs = updates.map(({ state, body }) => `${pageWords.eventStates[state]}: ${body}`);
    return {
      subject: `${pageName}: ${news.title}`.replace(/\s+/g, ' '),
      text: `${[news.title, ...paragraphs, this.publicUrl].join('\n\n')}\n`,
    };
  }
}
