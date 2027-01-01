import {
  DeliveryState,
  type IStatusReader,
  type IStatusStatement,
  SubscriberChannel,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { deliveryRules } from '../constants/delivery-rules.constant.js';
import { isInDoubtSql, toStoppingSql } from '../constants/mail-pause.constant.js';
import type { IClaimedDelivery } from '../interfaces/i-claimed-delivery.js';

/**
 * SQL for the next pause, by how long the trouble lasts at `?2`. The pauses so far add up to that, so none has to be counted:
 * after the first one it is as old as that, after the second as old as both.
 */
const nextPauseSql = `CASE ${deliveryRules.pauseMs
  .slice(0, -1)
  .map((pauseMs, index, pauses) => {
    const untilMs = pauses.slice(0, index + 1).reduce((sum, one) => sum + one, 0);
    return `WHEN ?2 - since < ${String(untilMs)} THEN ${String(pauseMs)}`;
  })
  .join(' ')} ELSE ${String(deliveryRules.pauseMs.at(-1))} END`;

/** SQL for whether the message `?4` to `?5` has not failed before. */
const isFirstFailureSql =
  '(SELECT delivery.reason IS NULL FROM delivery WHERE noticeId = ?4 AND subscriberId = ?5)';

/**
 * Stops the whole queue of emails while the provider takes nothing (F50, design part 2 §10.2).
 *
 * @remarks
 * The pause is a row in the database, so every server keeps to it. When it is over, the queue tries again. The row stays until a
 * message was taken: only that shows that the trouble is over. No message stops the queue by itself, whatever the provider says
 * about it: that takes a second one.
 */
export class MailPauseService {
  /**
   * @param reader - reads the database.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly clock: IClock,
  ) {}

  /**
   * Notes that a message met trouble that is about every message, as far as the provider says. Of one message alone nobody knows,
   * so it waits by itself, and another one is tried at once. When that one fails too, the whole queue is paused, for longer each
   * time.
   *
   * @remarks
   * A message that failed before, while others have gone since, notes nothing: its trouble is its own. Nor does one whose claim
   * has run out: its sender slept, and the provider may have taken others since.
   *
   * @param claimed - the message that met the trouble.
   * @param reason - the provider's words, without any address.
   * @returns the statement, for the batch that notes the message, before that.
   */
  toPause(
    { noticeId, subscriberId, leaseUntil }: IClaimedDelivery,
    reason: string,
  ): IStatusStatement {
    const isStoppingSql = toStoppingSql('?2');
    return {
      sql: `INSERT INTO mailPause (channel, since, untilAt, reason, isForAll)
  SELECT ?1, ?2, ?2 + ${String(deliveryRules.pauseMs[0])}, ?3, 0 WHERE EXISTS (SELECT 1 FROM delivery
    WHERE noticeId = ?4 AND subscriberId = ?5 AND state = '${DeliveryState.sending}' AND leaseUntil = ?6
      AND (reason IS NULL OR ${isInDoubtSql}))
  ON CONFLICT (channel) DO UPDATE SET isForAll = ${isFirstFailureSql}, reason = excluded.reason,
    untilAt = CASE WHEN ${isStoppingSql} THEN untilAt ELSE ?2 + ${nextPauseSql} END
  WHERE NOT ${isStoppingSql} OR (isForAll = 0 AND ${isFirstFailureSql})`,
      values: [
        ...[SubscriberChannel.email, this.clock.now().getTime(), reason],
        ...[noticeId, subscriberId, leaseUntil],
      ],
    };
  }

  /**
   * Ends the trouble once a message was taken. A pause of the whole queue that has just begun stays: that message was on its way
   * before.
   *
   * @returns the statement, for the batch that notes the message.
   */
  toEnd(): IStatusStatement {
    return {
      sql: `DELETE FROM mailPause WHERE channel = ?1 AND NOT (isForAll = 1 AND ${toStoppingSql('?2')})`,
      values: [SubscriberChannel.email, this.clock.now().getTime()],
    };
  }

  /** @returns whether nothing at all may go out now. */
  async isPaused(): Promise<boolean> {
    const rows = await this.reader.readAll<object>({
      sql: `SELECT 1 FROM mailPause WHERE channel = ?1 AND isForAll = 1 AND ${toStoppingSql('?2')}`,
      values: [SubscriberChannel.email, this.clock.now().getTime()],
    });
    return rows.length > 0;
  }

  /** @returns whether trouble was met, and no message was taken since. Then one message at a time is enough. */
  async isInDoubt(): Promise<boolean> {
    const rows = await this.reader.readAll<object>({
      sql: `SELECT 1 WHERE ${isInDoubtSql}`,
      values: [],
    });
    return rows.length > 0;
  }
}
