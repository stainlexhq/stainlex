import {
  DeliveryState,
  type IStatusMailOutcome,
  type IStatusStatement,
  LeaseName,
  logLine,
  NoticeKind,
  StatusConfigPart,
  StatusMailVerdict,
  toLeaveHeaders,
} from '@stainlex/status';

import { confirmMailRules } from '../constants/confirm-mail-rules.constant.js';
import { subscriberWords } from '../constants/subscriber-words.constant.js';
import type { IConfirmMailParts } from '../interfaces/i-confirm-mail-parts.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';

/** One mail that is to go out. */
interface IDueMailRow {
  kind: NoticeKind.confirm | NoticeKind.manage;
  noticeId: string;
  subscriberId: string;
  address: string;
  linkToken: string;
  pageName: string;
}

/**
 * The mails with a person's own link to send now, the oldest first. None goes out while a restored page waits for an owner (design part 3
 * §16.2): whoever is in it may have left since. The first condition on the state is that of the index `deliveryDue`.
 */
const dueMails = `FROM delivery JOIN notice ON notice.id = noticeId
    JOIN subscriber ON subscriber.id = subscriberId JOIN page ON page.id = notice.pageId
  WHERE delivery.state IN ('waiting','sending') AND delivery.state = '${DeliveryState.waiting}' AND dueAt <= ?1
    AND kind IN ('${NoticeKind.confirm}','${NoticeKind.manage}') AND NOT EXISTS (SELECT 1 FROM publication
      WHERE publication.pageId = notice.pageId AND restoredAt IS NOT NULL)
  ORDER BY dueAt, delivery.rowid`;

/** What becomes of a delivery by what the provider said. */
const statesByVerdict: Readonly<Record<StatusMailVerdict, DeliveryState>> = {
  [StatusMailVerdict.accepted]: DeliveryState.sent,
  [StatusMailVerdict.never]: DeliveryState.refused,
  [StatusMailVerdict.tryLater]: DeliveryState.waiting,
};

/**
 * Sends the mails that ask a new subscriber to confirm, and those with the link to a subscription (F50, design part 2 §10.1):
 * the first messages of the queue.
 *
 * @remarks
 * It sends one after the other, and nothing but these. Each is read just before it goes, so whoever left meanwhile gets none. The sender of task 1790 takes the same rows of `delivery`, so
 * it replaces this part. After a crash a mail may go twice, which does no harm: both have the same link.
 */
export class ConfirmMailPartService implements ITickPart {
  readonly leaseName = LeaseName.mail;

  readonly configPart = StatusConfigPart.email;

  /** @param parts - what it sends with. */
  constructor(private readonly parts: IConfirmMailParts) {}

  /** @returns whether a mail is to go out now. It is asked every second, and costs one small read. */
  async hasDueMail(): Promise<boolean> {
    const { clock, store } = this.parts;
    const rows = await store.reader.readAll<object>({
      sql: `SELECT 1 ${dueMails} LIMIT 1`,
      values: [clock.now().getTime()],
    });
    return rows.length > 0;
  }

  /** Sends what is due. After a temporary failure the rest waits for the next run: the provider may be what fails. */
  async run(): Promise<void> {
    const { clock, reportFailure, store } = this.parts;
    for (let count = 0; count < confirmMailRules.batchSize; count += 1) {
      const [mail] = await store.reader.readAll<IDueMailRow>({
        sql: `SELECT kind, noticeId, subscriberId, address, linkToken, page.name AS pageName ${dueMails} LIMIT 1`,
        values: [clock.now().getTime()],
      });
      if (mail === undefined) return;
      const outcome = await this.send(mail);
      await store.outsideWrites.write([this.toOutcomeStatement(mail, outcome)]);
      if (outcome.verdict === StatusMailVerdict.tryLater) {
        reportFailure(
          logLine`The link for the subscriber ${mail.subscriberId} was not sent yet: ${outcome.reason ?? ''}`,
        );
        return;
      }
    }
  }

  /** Keeps nothing: the log and the team have it, and the next run looks at everything again. */
  noteFailure(): Promise<void> {
    return Promise.resolve();
  }

  /** Sends one mail. Nothing in it comes from whoever typed the address, so nobody can send words of their own with it. */
  private send({ address, kind, linkToken, pageName }: IDueMailRow): Promise<IStatusMailOutcome> {
    const { mailer, subscriberUrl } = this.parts;
    const isManage = kind === NoticeKind.manage;
    const words = isManage ? subscriberWords.manageMail : subscriberWords.mail;
    const name = pageName.replace(/\s+/g, ' ');
    const link = new URL(`/${kind}/${linkToken}`, subscriberUrl).href;
    return mailer.send({
      to: address,
      subject: words.subject(name),
      text: `${[words.request(name), link, words.notYou].join('\n\n')}\n`,
      ...(isManage ? { headers: toLeaveHeaders(subscriberUrl, linkToken) } : {}),
    });
  }

  /** @returns the statement that notes what became of a mail. */
  private toOutcomeStatement(
    { noticeId, subscriberId }: IDueMailRow,
    { reason, verdict }: IStatusMailOutcome,
  ): IStatusStatement {
    const dueAt = this.parts.clock.now().getTime() + confirmMailRules.retryAfterMs;
    return {
      sql: `UPDATE delivery SET state = ?1, reason = ?2, dueAt = ?3, attempts = attempts + 1
        WHERE noticeId = ?4 AND subscriberId = ?5`,
      values: [statesByVerdict[verdict], reason, dueAt, noticeId, subscriberId],
    };
  }
}
