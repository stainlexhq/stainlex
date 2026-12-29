import type { IRandom } from '@stainlex/writer-kit';

import { downtimeStatuses } from '../constants/component-statuses.constant.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IFirstSpanRow } from '../interfaces/i-first-span-row.js';
import type { IPageTimeZoneRow } from '../interfaces/i-page-time-zone-row.js';
import type { IStartDateChange } from '../interfaces/i-start-date-change.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { LocalTimeService } from './local-time.service.js';
import { createStatusId } from './status-id.function.js';

const downtimeStatusesSql = downtimeStatuses.map((status) => `'${status}'`).join(', ');

/**
 * Lets a component count from a day before it was put on the page (F50, SP-24; design part 2 §8.4).
 *
 * @remarks
 * Uptime comes from the spans, and a day without one has no information. So a start date in the past also records that the
 * component worked from that day until its first span. A later start date deletes nothing, because the days before it are
 * left out when uptime is worked out; it is refused when it would leave out downtime, as in Statuspage (raw 15 §2.3).
 */
export class ComponentStartDateService {
  /**
   * @param localTimes - finds the moment a day starts in the page's zone.
   * @param random - for the spans' ids.
   */
  constructor(
    private readonly localTimes: LocalTimeService,
    private readonly random: IRandom,
  ) {}

  /**
   * Makes the statements for a component's new start date; they come before those of `ComponentStatusService`.
   *
   * @param context - the write's reader and time.
   * @param change - the page, whose time zone counts, the component, and its new first day.
   * @returns the statements; none when there is no new day, or the record already reaches back to it.
   * @throws {ChangeRefusedException} when it is not a day, or there is downtime before it.
   */
  async planStartDate(
    { reader, atMs }: IContentWriteContext,
    { pageId, componentId, startDate }: IStartDateChange,
  ): Promise<IStatusStatement[]> {
    if (startDate === null) return [];
    const [page] = await reader.readAll<IPageTimeZoneRow>({
      sql: 'SELECT timeZone FROM page WHERE id = ?1',
      values: [pageId],
    });
    const { moment } = this.localTimes.readTime(`${startDate}T00:00`, page?.timeZone ?? '');
    if (moment === null) throw new ChangeRefusedException(ChangeRefusal.startDateUnreadable);
    const startMs = Date.parse(moment);
    const [firstSpan] = await reader.readAll<IFirstSpanRow>({
      sql: `SELECT id, status, startedAt, EXISTS (
    SELECT 1 FROM componentStatusSpan WHERE componentId = ?1 AND status IN (${downtimeStatusesSql})
      AND startedAt < ?2 AND (endedAt IS NULL OR endedAt > startedAt)
  ) OR EXISTS (
    SELECT 1 FROM componentDay WHERE componentId = ?1 AND day < ?3 AND majorSeconds + partialSeconds > 0
  ) AS hasDowntimeBefore
  FROM componentStatusSpan WHERE componentId = ?1 ORDER BY startedAt, endedAt IS NULL, endedAt LIMIT 1`,
      values: [componentId, startMs, startDate],
    });
    if (firstSpan === undefined) {
      return startMs < atMs ? [this.toWorkingSpan(componentId, startMs, null)] : [];
    }
    if (firstSpan.hasDowntimeBefore === 1) {
      throw new ChangeRefusedException(ChangeRefusal.startDateAfterDowntime);
    }
    return this.extendBack(componentId, firstSpan, startMs);
  }

  /** @returns what makes the record start at a moment, if it starts later. */
  private extendBack(
    componentId: string,
    { id, status, startedAt }: IFirstSpanRow,
    startMs: number,
  ): IStatusStatement[] {
    if (startMs >= startedAt) return [];
    if (status !== ComponentStatus.operational) {
      return [this.toWorkingSpan(componentId, startMs, startedAt)];
    }
    return [
      {
        sql: 'UPDATE componentStatusSpan SET startedAt = ?2 WHERE id = ?1',
        values: [id, startMs],
      },
    ];
  }

  /** @returns the insert of a span in which the component worked. */
  private toWorkingSpan(
    componentId: string,
    startedAt: number,
    endedAt: number | null,
  ): IStatusStatement {
    return {
      sql: `INSERT INTO componentStatusSpan (id, componentId, status, startedAt, endedAt)
  VALUES (?1, ?2, ?3, ?4, ?5)`,
      values: [
        createStatusId(this.random),
        ...[componentId, ComponentStatus.operational, startedAt, endedAt],
      ],
    };
  }
}
