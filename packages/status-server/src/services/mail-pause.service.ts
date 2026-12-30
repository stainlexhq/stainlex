import {
  DeliveryState,
  type IStatusReader,
  type IStatusStatement,
  StatusConfigPart,
  SubscriberChannel,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { deliveryRules } from '../constants/delivery-rules.constant.js';
import { toStoppingSql } from '../constants/mail-pause.constant.js';
import { teamAlertWords } from '../constants/team-alert-words.constant.js';
import type { IClaimedDelivery } from '../interfaces/i-claimed-delivery.js';
import type { TeamAlertService } from './team-alert.service.js';

/** Why the queue waits. */
interface IPauseRow {
  reason: string;
}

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

/**
 * Stops the whole queue of emails while the provider takes nothing, and tells the team (F50, design part 2 §10.2).
 *
 * @remarks
 * The pause is a row in the database, so every server keeps to it. When it is over, the queue tries again. The row stays until a
 * message was taken: only that shows that the trouble is over.
 */
export class MailPauseService {
  /**
   * @param reader - reads the database.
   * @param alerts - tells the team.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly alerts: Pick<TeamAlertService, 'tellTroubles'>,
    private readonly clock: IClock,
  ) {}

  /**
   * Pauses the queue, for longer each time it fails again. Of several messages that fail at once only the first counts, and one
   * whose claim has run out does not: its sender slept, and the provider may have taken others since.
   *
   * @param claimed - the message that met the trouble.
   * @param reason - the provider's words, without any address.
   * @returns the statement, for the batch that notes the message, before that.
   */
  toPause(
    { noticeId, subscriberId, leaseUntil }: IClaimedDelivery,
    reason: string,
  ): IStatusStatement {
    return {
      sql: `INSERT INTO mailPause (channel, since, untilAt, reason)
  SELECT ?1, ?2, ?2 + ${String(deliveryRules.pauseMs[0])}, ?3 WHERE EXISTS (SELECT 1 FROM delivery
    WHERE noticeId = ?4 AND subscriberId = ?5 AND state = '${DeliveryState.sending}' AND leaseUntil = ?6)
  ON CONFLICT (channel) DO UPDATE SET untilAt = ?2 + ${nextPauseSql}, reason = excluded.reason WHERE NOT ${toStoppingSql('?2')}`,
      values: [
        ...[SubscriberChannel.email, this.clock.now().getTime(), reason],
        ...[noticeId, subscriberId, leaseUntil],
      ],
    };
  }

  /**
   * Ends the trouble once a message was taken. A pause that has just begun stays: that message was on its way before.
   *
   * @returns the statement, for the batch that notes the message.
   */
  toEnd(): IStatusStatement {
    return {
      sql: `DELETE FROM mailPause WHERE channel = ?1 AND NOT ${toStoppingSql('?2')}`,
      values: [SubscriberChannel.email, this.clock.now().getTime()],
    };
  }

  /** @returns whether nothing may go out now. */
  async isPaused(): Promise<boolean> {
    const rows = await this.reader.readAll<object>({
      sql: `SELECT 1 FROM mailPause WHERE channel = ?1 AND ${toStoppingSql('?2')}`,
      values: [SubscriberChannel.email, this.clock.now().getTime()],
    });
    return rows.length > 0;
  }

  /** Tells the team once that nothing goes out, in the provider's words, and once that it does again. Call it after each run. */
  async tellTeam(): Promise<void> {
    const rows = await this.reader.readAll<IPauseRow>({
      sql: 'SELECT reason FROM mailPause WHERE channel = ?1',
      values: [SubscriberChannel.email],
    });
    const { subject, text } = teamAlertWords.mailPaused;
    const troubles = rows.map(({ reason }) => ({
      ...{ subject, code: 'Status/MailPaused', reason: text(reason) },
    }));
    await this.alerts.tellTroubles(StatusConfigPart.email, troubles, []);
  }
}
