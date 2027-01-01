import type { IClock } from '@stainlex/writer-kit';

import { clockTimes } from '../constants/clock-times.constant.js';
import { restoreActions } from '../constants/restore-actions.constant.js';
import { toReminderAfterNewsSql } from '../constants/reminder-after-news.constant.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { ICatchUpGate } from '../ports/catch-up-gate.port.js';

const { remindBeforeMs, missedAfterMs } = clockTimes;

/**
 * SQL for the downtime of page `?1` of which people are to be reminded at `?2`: its hour before has come, less than 15 minutes ago,
 * and people were told nothing about it in the 60 minutes before that, or since. Nor was the page restored since that hour: then
 * the lost server has perhaps sent it, and nobody gets it twice.
 */
const dueSql = `FROM incident WHERE pageId = ?1 AND kind = 'maintenance' AND state = 'scheduled'
    AND scheduledFor > ?2 AND scheduledFor - ${String(remindBeforeMs)} BETWEEN ?2 - ${String(missedAfterMs)} AND ?2
    AND COALESCE(json_extract(stepsJson, '$.telling.isReminding'), 1) = 1
    AND NOT EXISTS (SELECT 1 FROM change WHERE pageId = incident.pageId AND action = '${restoreActions.restore}'
      AND at >= scheduledFor - ${String(remindBeforeMs)})
    AND NOT EXISTS (SELECT 1 FROM notice WHERE subjectKind = 'incident' AND subjectId = incident.id
      AND (${toReminderAfterNewsSql('scheduledFor', 'notice.createdAt')}
        OR (notice.kind = 'reminder' AND notice.occasion = CAST(incident.scheduledFor - ${String(remindBeforeMs)} AS TEXT))))`;

/** Writes down that subscribers are to be reminded of downtime one hour before it starts (F50, design part 2 §8.2; SP-55). */
export class DowntimeReminderService {
  /**
   * @param store - holds the downtime and the notices.
   * @param gate - says whether everything written without the admin is taken in: the downtime may be cancelled.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly gate: ICatchUpGate,
    private readonly clock: IClock,
  ) {}

  /**
   * Makes a notice for each downtime whose reminder is due.
   *
   * @remarks
   * All conditions are in the one statement that makes them. The reminder of a start has one id, so two servers make one.
   *
   * @param pageId - the page.
   */
  async remindDue(pageId: string): Promise<void> {
    const values = [pageId, this.clock.now().getTime()];
    const due = await this.store.reader.readAll<object>({
      sql: `SELECT 1 ${dueSql} LIMIT 1`,
      values,
    });
    if (due.length === 0 || !(await this.gate.isCaughtUp(pageId))) return;
    await this.store.outsideWrites.write([
      {
        sql: `INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt)
  SELECT id || '-' || (scheduledFor - ${String(remindBeforeMs)}), pageId, 'incident', id, 'reminder',
    CAST(scheduledFor - ${String(remindBeforeMs)} AS TEXT), 0,
    json_object('revision', 0, 'componentIds', json((SELECT json_group_array(componentId) FROM incidentComponent
      WHERE incidentId = incident.id))), ?2
  ${dueSql} ON CONFLICT DO NOTHING`,
        values,
      },
    ]);
  }
}
