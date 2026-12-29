import { draftRules } from '../constants/draft-rules.constant.js';
import type { INoticeComponent } from '../interfaces/i-notice-component.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { PageTimeService } from './page-time.service.js';
import { readTimeZone } from './read-draft-facts.function.js';

/** A component as the query gives it. */
interface INoticeComponentRow extends Omit<INoticeComponent, 'isAutomatic' | 'isLimited'> {
  isAutomatic: 0 | 1;
  automaticDay: string | null;
  automaticCount: number | null;
}

const pageTime = new PageTimeService();

/**
 * Reads the components of a page for the messages to the team (F50, design part 2 §6.5 and §6.6).
 *
 * @param reader - reads the database.
 * @param pageId - the page.
 * @param nowMs - now, which says what day it is.
 * @returns the components, by id.
 */
export async function readNoticeComponents(
  reader: IStatusReader,
  pageId: string,
  nowMs: number,
): Promise<ReadonlyMap<string, INoticeComponent>> {
  const [timeZone, rows] = await Promise.all([
    readTimeZone(reader, pageId),
    reader.readAll<INoticeComponentRow>({
      sql: `SELECT component.id, component.name, component.isAutomatic, signal.automaticDay, signal.automaticCount
  FROM component LEFT JOIN signal ON signal.componentId = component.id WHERE component.pageId = ?1`,
      values: [pageId],
    }),
  ]);
  const today = pageTime.toDay(nowMs, timeZone);
  return new Map(
    rows.map(({ id, name, isAutomatic, automaticDay, automaticCount }) => {
      const isLimited =
        automaticDay === today && (automaticCount ?? 0) >= draftRules.automaticPerDay;
      return [id, { id, name, isAutomatic: isAutomatic === 1, isLimited }];
    }),
  );
}
