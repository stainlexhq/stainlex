import {
  type ISiteEvent,
  type ISiteEventUpdate,
  type IStatusMail,
  type IStatusReader,
  type ISubscriberMailRequest,
  NoticeKind,
  readPageFields,
  SiteModelMapperService,
  SiteRowsService,
  type SubscriberMailService,
} from '@stainlex/status';

import type { IClaimedDelivery } from '../interfaces/i-claimed-delivery.js';
import type { IDeliveryMailAddresses } from '../interfaces/i-delivery-mail-addresses.js';
import { toMailPage } from './mail-page.function.js';
import { SubscriberChoiceService } from './subscriber-choice.service.js';

/** A message with its person and its page. */
interface IDeliveryMailRow {
  kind: NoticeKind;
  occasion: string;
  subjectId: string;
  address: string;
  linkToken: string;
  isWholePage: 0 | 1;
  pageId: string;
  /** Which edition of the content it is: every change of it makes another one. */
  revision: number;
  name: string;
  timeZone: string;
  settingsJson: string;
}

/** An incident as it was in one edition of the content. */
interface IKnownEvent {
  subjectId: string;
  revision: number;
  /** `undefined` for one that readers cannot see. */
  event: ISiteEvent | undefined;
}

/**
 * Collects what the email for one person says (F50, design part 2 §10.2). `SubscriberMailService` writes it.
 *
 * @remarks
 * It reads everything at the moment of sending, so that a correction made while the queue is worked off is in it. The incident is
 * kept for the next person until the content of the page has changed: with 1,100 components, reading it is most of the work of an
 * email. A kind that gets a text here must also join the kinds that `DeliveryLeaseService` lets go.
 */
export class DeliveryMailService {
  private readonly messageHost: string;

  private readonly rows: SiteRowsService;

  private readonly events = new SiteModelMapperService();

  private readonly choices: SubscriberChoiceService;

  /** The incident of the last message. */
  private known: IKnownEvent | null = null;

  /**
   * @param reader - reads the database.
   * @param mails - says what a mail looks like and says.
   * @param addresses - the page, and where the links of a person lead.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly mails: SubscriberMailService,
    private readonly addresses: IDeliveryMailAddresses,
  ) {
    this.messageHost = new URL(addresses.subscriberUrl).hostname;
    this.rows = new SiteRowsService(reader);
    this.choices = new SubscriberChoiceService(reader);
  }

  /**
   * Writes a message as it is right now.
   *
   * @param claimed - the message.
   * @returns the email, with the same `Message-ID` each time; `null` when nothing is left to say.
   */
  async write({ noticeId, subscriberId }: IClaimedDelivery): Promise<IStatusMail | null> {
    const [row] = await this.reader.readAll<IDeliveryMailRow>({
      sql: `SELECT kind, occasion, subjectId, address, linkToken, isWholePage, page.id AS pageId, revision, page.name,
    timeZone, settingsJson
  FROM notice JOIN subscriber ON subscriber.id = ?2 JOIN page ON page.id = notice.pageId WHERE notice.id = ?1`,
      values: [noticeId, subscriberId],
    });
    if (row === undefined) return null;
    const request = await this.collect(row, subscriberId);
    if (request === null) return null;
    const messageId = `${noticeId}.${subscriberId}@${this.messageHost}`;
    return { ...this.mails.compose(request), messageId };
  }

  /** @returns what to tell; `null` for an update that readers cannot see any more, and for a kind without a text. */
  private async collect(
    row: IDeliveryMailRow,
    subscriberId: string,
  ): Promise<ISubscriberMailRequest | null> {
    const { address, kind, linkToken, occasion } = row;
    const page = toMailPage(readPageFields(row), this.addresses);
    if (kind === NoticeKind.confirm || kind === NoticeKind.manage) {
      return { address, kind, linkToken, page };
    }
    if (kind !== NoticeKind.update && kind !== NoticeKind.reminder) return null;
    const event = await this.readEvent(row);
    const update = findUpdate(event, kind, occasion);
    if (event === undefined || update === undefined) return null;
    const componentNames =
      row.isWholePage === 1 ? null : await this.choices.listChosenNames(subscriberId);
    return { event, kind, page, subscriber: { address, componentNames, linkToken }, update };
  }

  /** @returns the incident as readers see it now. A change after the revision was read shows in a newer one, so nothing old is kept. */
  private async readEvent({
    pageId,
    revision,
    subjectId,
  }: IDeliveryMailRow): Promise<ISiteEvent | undefined> {
    if (this.known?.revision === revision && this.known.subjectId === subjectId) {
      return this.known.event;
    }
    const [event] = this.events.mapEvents(await this.rows.readEvent(pageId, subjectId));
    this.known = { subjectId, revision, event };
    return event;
  }
}

/** @returns the update to tell; of a reminder, which has none of its own, what was said last. */
function findUpdate(
  event: ISiteEvent | undefined,
  kind: NoticeKind,
  occasion: string,
): ISiteEventUpdate | undefined {
  const updates = event?.updates ?? [];
  return kind === NoticeKind.reminder ? updates[0] : updates.find(({ id }) => id === occasion);
}
