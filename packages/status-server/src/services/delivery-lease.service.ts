import {
  DeliveryState,
  type IStatusStatement,
  type IStatusStore,
  isFromBeforeEndSql,
  newsOrderSql,
  NoticeKind,
  NoticeSubjectKind,
  SubscriberState,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { deliveryRules, droppedReasons } from '../constants/delivery-rules.constant.js';
import { isNoticeOverSql } from '../constants/over-notice.constant.js';
import type { IClaimedDelivery } from '../interfaces/i-claimed-delivery.js';
import type { IDueDelivery } from '../interfaces/i-due-delivery.js';

const { waiting, sending, replaced, dropped } = DeliveryState;

/** The kinds that `DeliveryMailService` has a text for. Any other waits, unsent, for the release that has one. */
const sentKindsSql = `('${NoticeKind.confirm}', '${NoticeKind.manage}', '${NoticeKind.update}')`;

/** Everything a condition on a delivery looks at. */
const joinedSql = `delivery JOIN notice ON notice.id = delivery.noticeId
    JOIN subscriber ON subscriber.id = delivery.subscriberId`;

/**
 * SQL for whether this person gets a newer update of the same incident, which holds the earlier ones. It goes by the person and
 * not by the incident: the newer one may be for others only.
 *
 * @param isOver - whether that one is over for them, or still to be sent.
 */
function toNewerSql(isOver: boolean): string {
  return `(notice.subjectKind = '${NoticeSubjectKind.incident}'
    AND notice.kind IN ('${NoticeKind.update}', '${NoticeKind.reminder}') AND EXISTS (
      SELECT 1 FROM notice AS newer JOIN incidentUpdate AS newerUpdate ON newerUpdate.id = newer.occasion
        JOIN delivery AS next ON next.noticeId = newer.id AND next.subscriberId = delivery.subscriberId
        LEFT JOIN incidentUpdate AS ownUpdate ON ownUpdate.id = notice.occasion
      WHERE newer.subjectKind = notice.subjectKind AND newer.subjectId = notice.subjectId
        AND newer.kind = '${NoticeKind.update}'
        AND (newerUpdate.displayAt, newerUpdate.rowid) > (${newsOrderSql.join(', ')})
        AND next.state ${isOver ? 'NOT IN' : 'IN'} ('${waiting}', '${sending}')))`;
}

/**
 * SQL for whether the person still gets this. Whoever has left hears of no incident, but does get what somebody with their
 * address asks for, such as the mail to confirm.
 */
const isForPersonSql = `CASE notice.kind
    WHEN '${NoticeKind.confirm}' THEN subscriber.state <> '${SubscriberState.active}'
    ELSE subscriber.state = '${SubscriberState.active}' END
  AND (notice.subjectKind = '${NoticeSubjectKind.subscriber}'
    OR NOT EXISTS (SELECT 1 FROM suppression WHERE addressHash = subscriber.addressHash))`;

/**
 * SQL for what becomes of a delivery instead of being sent; `NULL` when it is to be sent. It is replaced only once the newer
 * one is over: until then that may be taken back, and this one is news again.
 */
const endingSql = `CASE WHEN ${toNewerSql(true)} THEN '${replaced}'
    WHEN (notice.kind = '${NoticeKind.update}' AND ${isFromBeforeEndSql}) OR NOT (${isForPersonSql}) THEN '${dropped}' END`;

/**
 * SQL for whether the page may send at all: not while a restored one waits for its owner, nor while the public page is known to
 * hold changes that are not in this database. Another server may have told people then.
 */
const isPageSendingSql = `NOT EXISTS (SELECT 1 FROM publication WHERE publication.pageId = notice.pageId
    AND (restoredAt IS NOT NULL OR behindSince IS NOT NULL))`;

/**
 * SQL for whether a delivery is there for whoever claims it, at `?1`; a claim that ends after `?2` does not count. One whose
 * person is still to get a newer update stands back.
 */
const isDueSql = `delivery.state IN ('waiting','sending') AND dueAt <= ?1
    AND (delivery.state = '${waiting}' OR COALESCE(leaseUntil, 0) <= ?1 OR leaseUntil > ?2)
    AND notice.kind IN ${sentKindsSql} AND ${isPageSendingSql} AND NOT ${toNewerSql(false)}`;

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
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly clock: IClock,
  ) {}

  /**
   * @param pageId - the page.
   * @returns whether a message is due, or a notice is to be finished. It is asked every second, and costs one small read.
   */
  async hasWork(pageId: string): Promise<boolean> {
    const rows = await this.store.reader.readAll<object>({
      sql: `SELECT 1 WHERE EXISTS (SELECT 1 FROM ${joinedSql} WHERE ${isDueSql} AND notice.pageId = ?3)
    OR EXISTS (SELECT 1 FROM notice WHERE pageId = ?3 AND ${isNoticeOverSql})`,
      values: [...this.readTimes(), pageId],
    });
    return rows.length > 0;
  }

  /**
   * Reads what is due. What one person waits for, such as the mail that asks to confirm, comes before what goes to everybody;
   * else the oldest comes first.
   *
   * @param pageId - the page.
   * @returns one batch; none when nothing is due.
   */
  listDue(pageId: string): Promise<IDueDelivery[]> {
    return this.store.reader.readAll<IDueDelivery>({
      sql: `SELECT noticeId, subscriberId, delivery.state, leaseUntil, ${endingSql} AS ending
  FROM ${joinedSql} WHERE ${isDueSql} AND notice.pageId = ?3
  ORDER BY notice.subjectKind = '${NoticeSubjectKind.subscriber}' DESC, dueAt, delivery.rowid LIMIT ?4`,
      values: [...this.readTimes(), pageId, deliveryRules.batchSize],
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
    const [claimedCount] = await this.store.outsideWrites.write([
      this.toChange(due, `state = '${sending}', leaseUntil = ?7`, [leaseUntil]),
    ]);
    return claimedCount === 1 ? { noticeId, subscriberId, leaseUntil } : null;
  }

  /**
   * Ends messages that are not to be sent any more, each only if that still holds.
   *
   * @param ended - the messages as they were read, with what becomes of them.
   */
  async end(ended: readonly IDueDelivery[]): Promise<void> {
    if (ended.length === 0) return;
    await this.store.outsideWrites.write(
      ended.map((due) =>
        this.toChange(due, 'state = ?7, leaseUntil = NULL, reason = ?8', [
          ...[due.ending, due.ending === dropped ? droppedReasons.outdated : null],
        ]),
      ),
    );
  }

  /** @returns the statement that changes a message if it is as it was read, and still has the ending that was read. */
  private toChange(
    { noticeId, subscriberId, state, leaseUntil, ending }: IDueDelivery,
    changeSql: string,
    values: IStatusStatement['values'],
  ): IStatusStatement {
    return {
      sql: `UPDATE delivery SET ${changeSql}
  WHERE noticeId = ?1 AND subscriberId = ?2 AND state = ?3 AND leaseUntil IS ?4 AND dueAt <= ?6 AND EXISTS (SELECT 1 FROM notice, subscriber
    WHERE notice.id = delivery.noticeId AND subscriber.id = delivery.subscriberId AND ${isPageSendingSql}
      AND NOT ${toNewerSql(false)} AND ${endingSql} IS ?5)`,
      values: [
        noticeId,
        subscriberId,
        state,
        leaseUntil,
        ending,
        this.clock.now().getTime(),
        ...values,
      ],
    };
  }

  /** @returns now, and the end from which a claim is not believed. */
  private readTimes(): [number, number] {
    const nowMs = this.clock.now().getTime();
    return [nowMs, nowMs + deliveryRules.longestBelievedMs];
  }
}
