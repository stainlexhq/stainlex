import { claimedByHand, downtimeStatuses } from '../constants/component-statuses.constant.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IFirstClaimRow } from '../interfaces/i-first-claim-row.js';
import type { IPageTimeZoneRow } from '../interfaces/i-page-time-zone-row.js';
import type { IStartDateChange } from '../interfaces/i-start-date-change.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ComponentHistoryService } from './component-history.service.js';
import type { LocalTimeService } from './local-time.service.js';
import { assertMomentsInRange } from './moment-range.function.js';

const downtimeStatusesSql = downtimeStatuses.map((status) => `'${status}'`).join(', ');

/**
 * Lets a component count from a day before it was put on the page (F50, SP-24; design part 2 §8.4).
 *
 * @remarks
 * Uptime comes from the spans, and a day without one has no information. So a start date in the past also records that the
 * component worked from that day until its record began, except while a past incident says otherwise. A later start date deletes nothing, because the days before it are
 * left out when uptime is worked out; it is refused when it would leave out downtime, as in Statuspage (raw 15 §2.3).
 */
export class ComponentStartDateService {
  /**
   * @param localTimes - finds the moment a day starts in the page's zone.
   * @param history - works the spans out again.
   */
  constructor(
    private readonly localTimes: LocalTimeService,
    private readonly history: ComponentHistoryService,
  ) {}

  /**
   * Makes the statements for a component's new start date; they come before those of `ComponentStatusService`.
   *
   * @param context - the write's reader and time.
   * @param change - the page, whose time zone counts, the component, and its new first day.
   * @returns the statements; none when there is no new day, or the record already reaches back to it.
   * @throws {ChangeRefusedException} when it is not a day, not in the years 2000 to 2100, or there is downtime before
   *   it.
   */
  async planStartDate(
    { reader, atMs }: IContentWriteContext,
    { pageId, componentId, startDate }: IStartDateChange,
  ): Promise<IStatusStatement[]> {
    if (startDate === null) return [];
    const startMs = await this.readDayStart(reader, pageId, startDate);
    const firstClaim = await readFirstClaim(reader, componentId, [startDate, startMs]);
    if (firstClaim?.hasDowntimeBefore === 1) {
      throw new ChangeRefusedException(ChangeRefusal.startDateAfterDowntime);
    }
    // A new component has no claim yet; its record would begin now.
    if (startMs >= (firstClaim?.startedAt ?? atMs)) return [];
    return [
      toEarlierClaim(componentId, startMs, firstClaim),
      ...(await this.history.planSpans(reader, [{ componentId, startMs }])),
    ];
  }

  /** @returns the moment a day starts in the page's zone; throws when it is not a day. */
  private async readDayStart(
    reader: IStatusReader,
    pageId: string,
    startDate: string,
  ): Promise<number> {
    const [page] = await reader.readAll<IPageTimeZoneRow>({
      sql: 'SELECT timeZone FROM page WHERE id = ?1',
      values: [pageId],
    });
    const { moment } = this.localTimes.readTime(`${startDate}T00:00`, page?.timeZone ?? '');
    if (moment === null) throw new ChangeRefusedException(ChangeRefusal.startDateUnreadable);
    const startMs = Date.parse(moment);
    assertMomentsInRange({ startDate: startMs });
    return startMs;
  }
}

/** @returns the component's first claim by hand, and whether there is downtime before a day; nothing for a new one. */
async function readFirstClaim(
  reader: IStatusReader,
  componentId: string,
  [startDate, startMs]: readonly [string, number],
): Promise<IFirstClaimRow | undefined> {
  const [firstClaim] = await reader.readAll<IFirstClaimRow>({
    sql: `SELECT status, startedAt, EXISTS (
  SELECT 1 FROM componentStatusSpan WHERE componentId = ?1 AND status IN (${downtimeStatusesSql})
    AND startedAt < ?2 AND (endedAt IS NULL OR endedAt > startedAt)
) OR EXISTS (
  SELECT 1 FROM componentDay WHERE componentId = ?1 AND day < ?3 AND majorSeconds + partialSeconds > 0
) AS hasDowntimeBefore
FROM componentClaim WHERE componentId = ?1 AND claimedBy = '${claimedByHand}' ORDER BY startedAt, rowid LIMIT 1`,
    values: [componentId, startMs, startDate],
  });
  return firstClaim;
}

/** @returns the statement that makes the record start at an earlier moment, with the component working from then on. */
function toEarlierClaim(
  componentId: string,
  startMs: number,
  firstClaim: IFirstClaimRow | undefined,
): IStatusStatement {
  if (firstClaim?.status === ComponentStatus.operational) {
    return {
      sql: `UPDATE componentClaim SET startedAt = ?2 WHERE rowid = (
  SELECT rowid FROM componentClaim WHERE componentId = ?1 AND claimedBy = '${claimedByHand}' ORDER BY startedAt, rowid LIMIT 1)`,
      values: [componentId, startMs],
    };
  }
  return {
    sql: `INSERT INTO componentClaim (componentId, claimedBy, status, startedAt, endedAt)
  VALUES (?1, '${claimedByHand}', '${ComponentStatus.operational}', ?2, ?3)`,
    values: [componentId, startMs, firstClaim?.startedAt ?? null],
  };
}
