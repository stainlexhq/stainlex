import {
  countedDeliveriesSql,
  DeliveryState,
  type IStatusMailOutcome,
  type IStatusStatement,
  type IStatusStore,
  NoticeKind,
  StatusMailVerdict,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { deliveryRules, droppedReasons } from '../constants/delivery-rules.constant.js';
import { isNoticeOverSql } from '../constants/over-notice.constant.js';
import type { IClaimedDelivery } from '../interfaces/i-claimed-delivery.js';

const { waiting, sending, sent, refused, dropped } = DeliveryState;

/**
 * SQL for how the deliveries of a notice ended, with those that were counted before. A notice can go out once more, for people
 * who joined; the deliveries of the first time may be deleted by then.
 */
const allCountsSql = `(SELECT json_group_object(state, rowCount) FROM (
    SELECT key AS state, SUM(value) AS rowCount FROM (
      SELECT key, value FROM json_each(COALESCE(notice.countsJson, '{}'))
      UNION ALL SELECT key, value FROM json_each(${countedDeliveriesSql})) GROUP BY key ORDER BY key))`;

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
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'outsideWrites'>,
    private readonly clock: IClock,
  ) {}

  /**
   * Notes what the provider said.
   *
   * @param claimed - the message.
   * @param outcome - the provider's answer.
   */
  async note(claimed: IClaimedDelivery, outcome: IStatusMailOutcome): Promise<void> {
    await this.store.outsideWrites.write(
      outcome.verdict === StatusMailVerdict.accepted
        ? this.toSent(claimed)
        : [this.toFailed(claimed, outcome)],
    );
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
   * Finishes the notices of which every delivery is over, with how many ended how.
   *
   * @param pageId - the page.
   */
  async finishNotices(pageId: string): Promise<void> {
    await this.store.outsideWrites.write([
      {
        sql: `UPDATE notice SET finishedAt = ?2, countsJson = ${allCountsSql} WHERE pageId = ?1 AND ${isNoticeOverSql}`,
        values: [pageId, this.clock.now().getTime()],
      },
    ]);
  }

  /** @returns the statements for a message that was sent. From the first one on, its update counts as told. */
  private toSent({ noticeId, subscriberId }: IClaimedDelivery): IStatusStatement[] {
    return [
      {
        sql: `UPDATE delivery SET state = '${sent}', leaseUntil = NULL, reason = NULL, attempts = attempts + 1
  WHERE noticeId = ?1 AND subscriberId = ?2 AND state IN ('${waiting}', '${sending}')`,
        values: [noticeId, subscriberId],
      },
      {
        sql: `UPDATE incidentUpdate SET isTold = 1
  WHERE id = (SELECT occasion FROM notice WHERE id = ?1 AND kind = '${NoticeKind.update}') AND isTold = 0`,
        values: [noticeId],
      },
    ];
  }

  /**
   * @returns the statement for a message that was not sent. Task 1791 puts its rules here: until then a message that may be
   *   sent later waits a fixed time, and one that was refused for good stays, with the reason.
   */
  private toFailed(
    claimed: IClaimedDelivery,
    { verdict, reason }: IStatusMailOutcome,
  ): IStatusStatement {
    const state = verdict === StatusMailVerdict.never ? refused : waiting;
    const dueAt = this.clock.now().getTime() + deliveryRules.retryAfterMs;
    return this.toOwnChange(
      claimed,
      'state = ?4, reason = ?5, dueAt = ?6, attempts = attempts + 1',
      [state, reason, dueAt],
    );
  }

  /** @returns the statement that changes a message and ends the claim, if the claim still stands. */
  private toOwnChange(
    { noticeId, subscriberId, leaseUntil }: IClaimedDelivery,
    changeSql: string,
    values: IStatusStatement['values'],
  ): IStatusStatement {
    return {
      sql: `UPDATE delivery SET leaseUntil = NULL, ${changeSql}
  WHERE noticeId = ?1 AND subscriberId = ?2 AND state = '${sending}' AND leaseUntil = ?3`,
      values: [noticeId, subscriberId, leaseUntil, ...values],
    };
  }
}
