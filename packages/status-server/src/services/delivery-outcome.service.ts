import {
  countedDeliveriesSql,
  DeliveryState,
  type IStatusMailOutcome,
  type IStatusStatement,
  type IStatusStore,
  NoticeKind,
  NoticeSubjectKind,
  StatusMailVerdict,
  SubscriberChannel,
  SubscriberState,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import {
  deliveryRules,
  droppedReasons,
  expiredReasons,
} from '../constants/delivery-rules.constant.js';
import { isInDoubtSql } from '../constants/mail-pause.constant.js';
import { isNoticeOverSql } from '../constants/over-notice.constant.js';
import type { IClaimedDelivery } from '../interfaces/i-claimed-delivery.js';
import type { MailPauseService } from './mail-pause.service.js';

const { waiting, sending, sent, refused, dropped, expired, uncertain } = DeliveryState;

/**
 * SQL for how the deliveries of a notice ended, with those that were counted before. A notice can go out once more, for people
 * who joined; the deliveries of the first time may be deleted by then.
 */
const allCountsSql = `(SELECT json_group_object(state, rowCount) FROM (
    SELECT key AS state, SUM(value) AS rowCount FROM (
      SELECT key, value FROM json_each(COALESCE(notice.countsJson, '{}'))
      UNION ALL SELECT key, value FROM json_each(${countedDeliveriesSql})) GROUP BY key ORDER BY key))`;

/** SQL for how long a message waits after a temporary failure, by how often it was tried before that. */
const retryAfterSql = `CASE attempts ${deliveryRules.retryAfterMs
  .map((waitMs, attempts) => `WHEN ${String(attempts)} THEN ${String(waitMs)}`)
  .join(' ')} ELSE ${String(deliveryRules.retryAfterMs.at(-1))} END`;

/**
 * SQL for whether a delivery of the page `?1` has waited for too long at `?2`. One that a sender has is left to it, unless the claim
 * has run out, or was written by a clock that is wrong. Up to the row `?3` all are held: nobody knows yet whether they are lost.
 * A person's own link is never held, so an old one must not go out. One that is set aside is not lost: its person gets a newer update.
 */
const isExpiredSql = `(state = '${waiting}' OR (state = '${sending}'
    AND (COALESCE(leaseUntil, 0) <= ?2 OR leaseUntil > ?2 + ${String(deliveryRules.longestBelievedMs)})))
  AND newerNoticeId IS NULL AND (delivery.rowid > ?3 OR noticeId IN (SELECT id FROM notice
    WHERE pageId = ?1 AND finishedAt IS NULL AND subjectKind = '${NoticeSubjectKind.subscriber}')) AND noticeId IN (SELECT id FROM notice
    WHERE pageId = ?1 AND finishedAt IS NULL AND createdAt <= ?2 - ${String(deliveryRules.longestWaitMs)})`;

/** SQL for whether the claim that ends at `?3` still stands. */
const isOwnSql = `state = '${sending}' AND leaseUntil = ?3`;

/**
 * Notes what became of a message (F50, design part 2 §10.2).
 *
 * @remarks
 * What was sent is noted whoever has the message by now, since it is true. Anything else is noted only by the sender whose claim
 * still stands: the word of an earlier one must not send a message out again.
 */
export class DeliveryOutcomeService {
  /**
   * @param store - holds the queue.
   * @param pauses - pauses the whole queue, and ends that.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly pauses: Pick<MailPauseService, 'toPause' | 'toEnd'>,
    private readonly clock: IClock,
  ) {}

  /**
   * Notes what the provider said.
   *
   * @param claimed - the message.
   * @param outcome - the provider's answer.
   */
  async note(claimed: IClaimedDelivery, outcome: IStatusMailOutcome): Promise<void> {
    await this.store.outsideWrites.write(this.toNoted(claimed, outcome));
  }

  /**
   * Ends a claimed message of which nothing is left to send.
   *
   * @param claimed - the message.
   */
  async drop(claimed: IClaimedDelivery): Promise<void> {
    await this.store.outsideWrites.write([
      this.toOwnChange(claimed, `state = '${dropped}', reason = ?4`, [droppedReasons.noText]),
    ]);
  }

  /**
   * Looks for messages that have waited for too long.
   *
   * @param pageId - the page.
   * @param heldUpTo - the last row that is held, as `DeliveryHoldService` says.
   * @returns whether there are any. It is asked every second, and costs one small read.
   */
  async hasExpired(pageId: string, heldUpTo: number): Promise<boolean> {
    const rows = await this.store.reader.readAll<object>({
      sql: `SELECT 1 WHERE EXISTS (SELECT 1 FROM delivery WHERE ${isExpiredSql})`,
      values: [pageId, this.clock.now().getTime(), heldUpTo],
    });
    return rows.length > 0;
  }

  /**
   * Ends messages for which {@link hasExpired} is true, one piece of them, and finishes the notices of which nothing is left. Let the
   * server do other things before the next piece.
   *
   * @param pageId - the page.
   * @param heldUpTo - the last row that is held, as `DeliveryHoldService` says.
   * @param isTested - whether a test email has passed: when not, that is the cause.
   */
  async endExpired(pageId: string, heldUpTo: number, isTested: boolean): Promise<void> {
    const { notTaken, untested } = expiredReasons;
    const reasonSql = isTested ? "?4 || COALESCE(' The last answer: ' || reason, '')" : '?4';
    await this.store.outsideWrites.write([
      {
        sql: `UPDATE delivery SET state = '${expired}', leaseUntil = NULL, reason = ${reasonSql} WHERE rowid IN (
    SELECT rowid FROM delivery WHERE ${isExpiredSql} LIMIT ?5)`,
        values: [
          ...[pageId, this.clock.now().getTime(), heldUpTo],
          ...[isTested ? notTaken : untested, deliveryRules.pieceSize],
        ],
      },
      this.toFinished(pageId),
    ]);
  }

  /**
   * Finishes the notices of which every delivery is over, with how many ended how.
   *
   * @param pageId - the page.
   */
  async finishNotices(pageId: string): Promise<void> {
    await this.store.outsideWrites.write([this.toFinished(pageId)]);
  }

  private toFinished(pageId: string): IStatusStatement {
    return {
      sql: `UPDATE notice SET finishedAt = ?2, countsJson = ${allCountsSql} WHERE pageId = ?1 AND ${isNoticeOverSql}`,
      values: [pageId, this.clock.now().getTime()],
    };
  }

  /** @returns the statements for an answer. When it is about every message, this one has lost no attempt. */
  private toNoted(
    claimed: IClaimedDelivery,
    { verdict, reason }: IStatusMailOutcome,
  ): IStatusStatement[] {
    switch (verdict) {
      case StatusMailVerdict.accepted:
        return [...this.toSent(claimed, sent, null), this.pauses.toEnd()];
      case StatusMailVerdict.pause:
        return this.toSetBack(claimed, reason ?? '');
      case StatusMailVerdict.uncertain:
        // A provider that is this slow is given a rest too, or the whole queue would end like this.
        return [
          this.pauses.toPause(claimed, reason ?? ''),
          ...this.toSent(claimed, uncertain, reason),
        ];
      case StatusMailVerdict.never:
        return this.toRefused(claimed, reason);
      case StatusMailVerdict.tryLater:
        return [this.toRetry(claimed, reason)];
    }
  }

  /**
   * @returns the statements for a message that met trouble which may be about every message. Without a pause others have gone since it
   *   failed before: then it is tried again by itself, and that costs an attempt.
   */
  private toSetBack(claimed: IClaimedDelivery, reason: string): IStatusStatement[] {
    return [
      this.pauses.toPause(claimed, reason),
      this.toOwnChange(
        claimed,
        `state = '${waiting}', reason = ?4, attempts = attempts + NOT ${isInDoubtSql},
    dueAt = COALESCE((SELECT untilAt FROM mailPause WHERE channel = ?5), ?6 + ${retryAfterSql})`,
        [reason, SubscriberChannel.email, this.clock.now().getTime()],
      ),
    ];
  }

  /** @returns the statements for a message that was sent, or perhaps was. From the first one on, its update counts as told. */
  private toSent(
    { noticeId, subscriberId }: IClaimedDelivery,
    state: DeliveryState.sent | DeliveryState.uncertain,
    reason: string | null,
  ): IStatusStatement[] {
    return [
      {
        sql: `UPDATE delivery SET state = '${state}', leaseUntil = NULL, reason = ?3, attempts = attempts + 1
  WHERE noticeId = ?1 AND subscriberId = ?2 AND state IN ('${waiting}', '${sending}')`,
        values: [noticeId, subscriberId, reason],
      },
      {
        sql: `UPDATE incidentUpdate SET isTold = 1
  WHERE id = (SELECT occasion FROM notice WHERE id = ?1 AND kind = '${NoticeKind.update}') AND isTold = 0`,
        values: [noticeId],
      },
    ];
  }

  /** @returns the statement for a message that is tried again by itself. */
  private toRetry(claimed: IClaimedDelivery, reason: string | null): IStatusStatement {
    return this.toOwnChange(
      claimed,
      `state = '${waiting}', reason = ?4, attempts = attempts + 1, dueAt = ?5 + ${retryAfterSql}`,
      [reason, this.clock.now().getTime()],
    );
  }

  /**
   * @returns the statements for a message that was refused for good: its person gets no more, until an owner puts them back or
   *   they sign up again. Whoever has not confirmed yet is not a subscriber, and goes by themselves.
   */
  private toRefused(claimed: IClaimedDelivery, reason: string | null): IStatusStatement[] {
    const { noticeId, subscriberId, leaseUntil } = claimed;
    return [
      {
        sql: `UPDATE subscriber SET state = '${SubscriberState.quarantined}', quarantinedAt = ?4
  WHERE id = ?2 AND state = '${SubscriberState.active}' AND EXISTS (SELECT 1 FROM delivery
    WHERE noticeId = ?1 AND subscriberId = ?2 AND ${isOwnSql})`,
        values: [noticeId, subscriberId, leaseUntil, this.clock.now().getTime()],
      },
      this.toOwnChange(claimed, `state = '${refused}', reason = ?4, attempts = attempts + 1`, [
        reason,
      ]),
    ];
  }

  /** @returns the statement that changes a message and ends the claim, if the claim still stands. */
  private toOwnChange(
    { noticeId, subscriberId, leaseUntil }: IClaimedDelivery,
    changeSql: string,
    values: IStatusStatement['values'],
  ): IStatusStatement {
    return {
      sql: `UPDATE delivery SET leaseUntil = NULL, ${changeSql}
  WHERE noticeId = ?1 AND subscriberId = ?2 AND ${isOwnSql}`,
      values: [noticeId, subscriberId, leaseUntil, ...values],
    };
  }
}
