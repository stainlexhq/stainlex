import {
  DeliveryState,
  type IStatusStatement,
  type IStatusStore,
  NoticeKind,
  NoticeSubjectKind,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import {
  isFreeSql,
  isOtherOnItsWaySql,
  isOutdatedSql,
  isPageSendingSql,
  newerNoticesSql,
  sentKindsSql,
  toConditionTimes,
} from '../constants/delivery-conditions.constant.js';
import { deliveryRules, droppedReasons } from '../constants/delivery-rules.constant.js';
import { isInDoubtSql, toWaitingForPauseSql } from '../constants/mail-pause.constant.js';
import { isNoticeOverSql } from '../constants/over-notice.constant.js';
import type { IClaimedDelivery } from '../interfaces/i-claimed-delivery.js';
import type { IDueDelivery } from '../interfaces/i-due-delivery.js';
import type { ISignUpDay } from '../interfaces/i-sign-up-day.js';

const { sending, dropped } = DeliveryState;

const isOwnLinkSql = `notice.subjectKind = '${NoticeSubjectKind.subscriber}'`;

/** SQL for whether a message waits, since the provider takes nothing, or did not take this one. */
const isPausedSql = toWaitingForPauseSql('?1');

/** SQL for whether at least half of the sign-ups that `?9` allows were counted as `?7` since `?8`. */
const areSignUpsManySql =
  'EXISTS (SELECT 1 FROM rateCount WHERE bucket = ?7 AND windowStart > ?8 AND count * 2 >= ?9)';

/**
 * SQL for the order in which messages go. Whatever has failed before goes last, so that the message with which a trouble began is
 * never the one that tries whether it is over. A person's own link goes first, but in doubt it goes last: there can be many, and
 * strangers make them. So do the links to confirm on a day with many sign-ups, so that the news gets what the provider still takes.
 */
const orderSql = `delivery.reason IS NOT NULL, isOvertaken, CASE WHEN NOT (${isOwnLinkSql}) THEN 1
    WHEN ${isInDoubtSql} OR (notice.kind = '${NoticeKind.confirm}' AND ${areSignUpsManySql}) THEN 2 ELSE 0 END, dueAt, delivery.rowid`;

/** @returns SQL for the first `?5` messages of a notice whose time fits. Up to row `?6` only a person's own link goes. */
function toFirstRowsSql(timeSql: string): string {
  return `SELECT id FROM (SELECT delivery.rowid AS id FROM delivery WHERE delivery.noticeId = notice.id
      AND ${isFreeSql} AND newerNoticeId IS NULL AND NOT ${isPausedSql} AND ${timeSql} AND (${isOwnLinkSql} OR delivery.rowid > ?6)
    ORDER BY dueAt LIMIT ?5)`;
}

/**
 * SQL for what is due on the page `?4`: of each notice the first messages, by the index `deliveryDue`, so that the length of the
 * queue does not matter.
 */
const dueSql = `FROM notice CROSS JOIN delivery ON delivery.rowid IN (
    ${toFirstRowsSql('dueAt <= ?1')} UNION ALL ${toFirstRowsSql('dueAt > ?3')})
  JOIN subscriber ON subscriber.id = delivery.subscriberId
  WHERE notice.pageId = ?4 AND finishedAt IS NULL AND fannedOutAt IS NOT NULL AND notice.kind IN ${sentKindsSql}
    AND ${isPageSendingSql} AND NOT ${isOtherOnItsWaySql}`;

/**
 * Finds the messages to send, and gives each to one sender (F50, design part 2 §10.2).
 *
 * @remarks
 * The lease of the job only saves work: on some network mounts two servers can both believe that they hold it. So each message
 * is claimed by itself. One `UPDATE` names the state and the claim that its sender has read, and only the sender whose update
 * changes the row may send.
 */
export class DeliveryLeaseService {
  /**
   * @param store - holds the queue.
   * @param clock - the only source of now.
   * @param signUpDay - the sign-ups of the day. Once half of those it takes are used, the news goes before the links to confirm.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly clock: IClock,
    private readonly signUpDay: ISignUpDay,
  ) {}

  /**
   * @param pageId - the page.
   * @param heldUpTo - the last row that is held, as `DeliveryHoldService` says.
   * @returns whether a message is due, or a notice is to be finished. It is asked every second, and costs one small read.
   */
  async hasWork(pageId: string, heldUpTo: number): Promise<boolean> {
    const { batchSize } = deliveryRules;
    const rows = await this.store.reader.readAll<object>({
      sql: `SELECT 1 WHERE EXISTS (SELECT 1 ${dueSql})
    OR EXISTS (SELECT 1 FROM notice WHERE pageId = ?4 AND ${isNoticeOverSql})`,
      values: [...this.readTimes(), pageId, batchSize, heldUpTo],
    });
    return rows.length > 0;
  }

  /**
   * Reads what is due. What one person waits for, such as the mail that asks to confirm, comes before what goes to everybody, but
   * for the links to confirm on a day with many of them; else the oldest comes first. What has failed before comes last.
   *
   * @param pageId - the page.
   * @param heldUpTo - the last row that is held, as `DeliveryHoldService` says.
   * @returns one batch; none when nothing is due.
   */
  async listDue(pageId: string, heldUpTo: number): Promise<IDueDelivery[]> {
    const { bucket, rate } = this.signUpDay;
    const sinceMs = this.clock.now().getTime() - rate.windowMs;
    return this.store.reader.readAll<IDueDelivery>({
      sql: `SELECT noticeId, subscriberId, delivery.state, leaseUntil, ${isOutdatedSql} AS isOutdated,
    EXISTS (SELECT 1 ${newerNoticesSql}) AS isOvertaken
  ${dueSql} ORDER BY ${orderSql} LIMIT ?5`,
      values: [
        ...this.readTimes(),
        ...[pageId, deliveryRules.batchSize, heldUpTo],
        ...[await bucket, sinceMs, rate.maxRequests],
      ],
    });
  }

  /**
   * Claims one message. Everything that decides whether it is sent is looked at again in the same statement.
   *
   * @param due - the message as it was read.
   * @returns the claim; `null` when somebody else has it, or it is not to be sent any more.
   */
  async claim(due: IDueDelivery): Promise<IClaimedDelivery | null> {
    const { noticeId, subscriberId } = due;
    const leaseUntil = this.clock.now().getTime() + deliveryRules.leaseMs;
    // Another server, or a message of the run before, may have paused the queue since it was read.
    const conditionSql = `NOT ${isOutdatedSql} AND NOT ${isOtherOnItsWaySql} AND NOT ${isPausedSql}`;
    const [claimedCount] = await this.store.outsideWrites.write([
      this.toChange(due, `state = '${sending}', leaseUntil = ?8`, conditionSql, leaseUntil),
    ]);
    return claimedCount === 1 ? { noticeId, subscriberId, leaseUntil } : null;
  }

  /**
   * Ends messages that are outdated, each only if that still holds.
   *
   * @param outdated - the messages as they were read.
   */
  async end(outdated: readonly IDueDelivery[]): Promise<void> {
    if (outdated.length === 0) return;
    const changeSql = `state = '${dropped}', leaseUntil = NULL, reason = ?8`;
    await this.store.outsideWrites.write(
      outdated.map((due) => this.toChange(due, changeSql, isOutdatedSql, droppedReasons.outdated)),
    );
  }

  /** @returns the statement that changes a message if it is as it was read, nothing newer takes its place and a condition holds. */
  private toChange(
    { noticeId, subscriberId, state, leaseUntil }: IDueDelivery,
    changeSql: string,
    conditionSql: string,
    value: string | number,
  ): IStatusStatement {
    return {
      sql: `UPDATE delivery SET ${changeSql}
  WHERE noticeId = ?4 AND subscriberId = ?5 AND state = ?6 AND leaseUntil IS ?7 AND (dueAt <= ?1 OR dueAt > ?3)
    AND NOT EXISTS (SELECT 1 ${newerNoticesSql}) AND EXISTS (SELECT 1 FROM notice, subscriber
      WHERE notice.id = delivery.noticeId AND subscriber.id = delivery.subscriberId AND ${isPageSendingSql} AND ${conditionSql})`,
      values: [...this.readTimes(), noticeId, subscriberId, state, leaseUntil, value],
    };
  }

  private readTimes(): [number, number, number] {
    return toConditionTimes(this.clock.now().getTime());
  }
}
