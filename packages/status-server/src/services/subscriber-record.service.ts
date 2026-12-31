import {
  type DeliveryState,
  type IStatusStore,
  type ISubscriberConsent,
  type NoticeKind,
  pageWords,
  SubscriberState,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { subscriberWords } from '../constants/subscriber-words.constant.js';
import type { IScopeChoice } from '../interfaces/i-scope-choice.js';
import type { ISubscriberExport } from '../interfaces/i-subscriber-export.js';
import type { ISubscriberRecord } from '../interfaces/i-subscriber-record.js';
import type { SubscriberChoiceService } from './subscriber-choice.service.js';

/** A subscriber as the database has them, with the name of the page. */
interface ISubscriberRow extends Omit<ISubscriberRecord, 'choices' | 'consent' | 'isWholePage'> {
  isWholePage: 0 | 1;
  consentJson: string;
}

/** One email to them. */
interface IEmailRow {
  kind: NoticeKind;
  createdAt: number;
  state: DeliveryState;
  reason: string | null;
}

/** The subscriber of a link, once they have confirmed: before that there is no choice to change. */
const changeable = `SELECT id FROM subscriber WHERE linkToken = ?1 AND state <> '${SubscriberState.unconfirmed}'`;

/** @returns a time in ISO 8601. */
function toIsoTime(atMs: number): string {
  return new Date(atMs).toISOString();
}

/** Reads and changes what we keep of the one person whose link was opened (F50, design part 2 §10.1 and part 3 §17). */
export class SubscriberRecordService {
  /**
   * @param store - the store of the open status database.
   * @param clock - the only source of now.
   * @param publicUrl - the page, for the proof.
   * @param choices - knows what the person chose.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly clock: IClock,
    private readonly publicUrl: string,
    private readonly choices: SubscriberChoiceService,
  ) {}

  /**
   * Finds the person of a link.
   *
   * @param linkToken - the token of the link.
   * @returns what we keep of them; `null` when there is nobody.
   */
  find(linkToken: string): Promise<ISubscriberRecord | null> {
    return this.read('linkToken', linkToken);
  }

  /**
   * Finds a person for an owner of the page.
   *
   * @param id - the id of the subscriber.
   * @returns what we keep of them; `null` when there is nobody.
   */
  findById(id: string): Promise<ISubscriberRecord | null> {
    return this.read('subscriber.id', id);
  }

  /**
   * Keeps another choice, with the words the person agrees to by it.
   *
   * @param linkToken - the token of the link.
   * @param record - the person, as {@link find} gave them.
   * @param choice - what they want to hear of now.
   */
  async change(
    linkToken: string,
    { choices, pageName }: ISubscriberRecord,
    { componentIds, isWholePage }: IScopeChoice,
  ): Promise<void> {
    const names = choices.filter(({ id }) => componentIds.includes(id)).map(({ label }) => label);
    const consent: ISubscriberConsent = {
      at: this.clock.now().getTime(),
      text: pageWords.signUp.consent(pageName, isWholePage ? null : names),
      source: subscriberWords.changedSource(this.publicUrl),
      isOwn: true,
    };
    await this.store.outsideWrites.write([
      {
        sql: `UPDATE subscriber SET isWholePage = ?2, consentJson = ?3 WHERE id IN (${changeable})`,
        values: [linkToken, isWholePage ? 1 : 0, JSON.stringify(consent)],
      },
      {
        sql: `DELETE FROM subscriberComponent WHERE subscriberId IN (${changeable})`,
        values: [linkToken],
      },
      {
        sql: `INSERT INTO subscriberComponent (subscriberId, componentId)
          SELECT person.id, component.id FROM (${changeable}) AS person, component
          WHERE component.id IN (SELECT value FROM json_each(?2))`,
        values: [linkToken, JSON.stringify(componentIds)],
      },
    ]);
  }

  /**
   * Collects everything we keep of a person, for the file they download.
   *
   * @param record - the person.
   * @returns it, with the emails to them that are still known of.
   */
  async collectExport(record: ISubscriberRecord): Promise<ISubscriberExport> {
    const { address, confirmedAt, consent, createdAt, isWholePage, quarantinedAt } = record;
    return {
      ...{ address, isWholePage },
      components: await this.choices.listChosenNames(record.id),
      signedUpAt: toIsoTime(createdAt),
      confirmedAt: confirmedAt === null ? null : toIsoTime(confirmedAt),
      refusedSince: quarantinedAt === null ? null : toIsoTime(quarantinedAt),
      agreed: { ...consent, at: toIsoTime(consent.at) },
      emails: await this.listEmails(record.id),
    };
  }

  private async read(
    column: 'linkToken' | 'subscriber.id',
    value: string,
  ): Promise<ISubscriberRecord | null> {
    const [row] = await this.store.reader.readAll<ISubscriberRow>({
      sql: `SELECT subscriber.id, address, state, isWholePage, createdAt, confirmedAt, consentJson, quarantinedAt,
          page.name AS pageName
        FROM subscriber JOIN page ON page.id = pageId WHERE ${column} = ?1`,
      values: [value],
    });
    if (row === undefined) return null;
    const { consentJson, isWholePage, ...rest } = row;
    return {
      ...rest,
      isWholePage: isWholePage === 1,
      consent: JSON.parse(consentJson) as ISubscriberConsent,
      choices: await this.choices.listChoices(row.id),
    };
  }

  /** @returns the emails to a person that are still known of, the oldest first. */
  private async listEmails(subscriberId: string): Promise<ISubscriberExport['emails']> {
    const emails = await this.store.reader.readAll<IEmailRow>({
      sql: `SELECT kind, createdAt, state, reason FROM delivery JOIN notice ON notice.id = noticeId
        WHERE subscriberId = ?1 ORDER BY createdAt, noticeId`,
      values: [subscriberId],
    });
    return emails.map(({ createdAt, kind, reason, state }) => ({
      ...{ kind, at: toIsoTime(createdAt), state, reason },
    }));
  }
}
