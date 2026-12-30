import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IDowntimeListEntry } from '../interfaces/i-downtime-list-entry.js';
import type { IDowntimeListQuery } from '../interfaces/i-downtime-list-query.js';
import type { IDowntimeListRow } from '../interfaces/i-downtime-row.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { componentsJsonSql } from './read-incident-list.function.js';

/**
 * Reads some planned downtime of a page without the timelines (F50, design appendix §D, screen 5).
 *
 * @param reader - the store's reader.
 * @param pageId - the page.
 * @param query - which ones, and in which order.
 * @returns the downtime, by its planned start.
 */
export async function readDowntimeList(
  reader: IStatusReader,
  pageId: string,
  { states, limit, isLatestFirst, after }: IDowntimeListQuery,
): Promise<IDowntimeListEntry[]> {
  const [comesAfter, direction] = isLatestFirst ? ['<', 'DESC'] : ['>', 'ASC'];
  const rows = await reader.readAll<IDowntimeListRow>({
    sql: `SELECT id, name, state, startedAt, resolvedAt, scheduledFor, scheduledUntil,
    ${componentsJsonSql}
  FROM incident
  WHERE pageId = ?1 AND kind = 'maintenance' AND state IN (SELECT value FROM json_each(?2))
    AND (?3 IS NULL OR (scheduledFor, id) ${comesAfter} (?3, ?4))
  ORDER BY scheduledFor ${direction}, id ${direction} LIMIT ?5`,
    values: [pageId, JSON.stringify(states), after?.scheduledFor ?? null, after?.id ?? null, limit],
  });
  return rows.map(({ componentsJson, ...entry }) => ({
    ...entry,
    components: JSON.parse(componentsJson) as IClaimedStatus[],
  }));
}
