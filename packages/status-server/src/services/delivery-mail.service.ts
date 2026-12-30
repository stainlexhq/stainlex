import {
  type IMailPage,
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
  name: string;
  timeZone: string;
  settingsJson: string;
}

/**
 * Collects what the email for one person says (F50, design part 2 §10.2). `SubscriberMailService` writes it.
 *
 * @remarks
 * It reads everything at the moment of sending, so that a correction made while the queue is worked off is in it. A kind that
 * gets a text here must also join the kinds that `DeliveryLeaseService` lets go.
 */
export class DeliveryMailService {
  private readonly messageHost: string;

  private readonly pageUrl: string;

  private readonly rows: SiteRowsService;

  private readonly events = new SiteModelMapperService();

  private readonly choices: SubscriberChoiceService;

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
    this.pageUrl = addresses.publicUrl.replace(/\/$/, '');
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
      sql: `SELECT kind, occasion, subjectId, address, linkToken, isWholePage, page.id AS pageId, page.name, timeZone, settingsJson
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
    const { address, kind, linkToken, occasion, pageId, subjectId } = row;
    const page = this.toMailPage(row);
    if (kind === NoticeKind.confirm || kind === NoticeKind.manage) {
      return { address, kind, linkToken, page };
    }
    if (kind !== NoticeKind.update) return null;
    const [event] = this.events.mapEvents(await this.rows.readEvent(pageId, subjectId));
    const update = event?.updates.find(({ id }) => id === occasion);
    if (event === undefined || update === undefined) return null;
    const componentNames =
      row.isWholePage === 1 ? null : await this.choices.listChosenNames(subscriberId);
    return { event, kind, page, subscriber: { address, componentNames, linkToken }, update };
  }

  /** @returns what a mail needs to know of the page. A mail is light, so the logo is the one for a light page. */
  private toMailPage(row: IDeliveryMailRow): IMailPage {
    const { accentColour, darkLogoKey, logoKey, name, timeZone } = readPageFields(row);
    const key = logoKey ?? darkLogoKey;
    return {
      ...{ accentColour, name, timeZone, url: this.pageUrl },
      subscriberUrl: this.addresses.subscriberUrl,
      logoUrl: key === null ? null : `${this.pageUrl}/${key}`,
    };
  }
}
