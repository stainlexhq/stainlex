import type { IPositionRow } from '../interfaces/i-position-row.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/**
 * Finds the place after the last one of a list (F50, SP-13).
 *
 * @param reader - the content write's reader.
 * @param pageId - the page.
 * @param groupId - the group whose list it is; `null` for the page's own, where groups and components without one stand.
 * @returns the place.
 */
export async function readNextPosition(
  reader: IStatusReader,
  pageId: string,
  groupId: string | null,
): Promise<number> {
  const [row] = await reader.readAll<IPositionRow>({
    sql: `SELECT COALESCE(MAX(position) + 1, 0) AS position FROM (
    SELECT position FROM component WHERE pageId = ?1 AND groupId IS ?2
    UNION ALL
    SELECT position FROM componentGroup WHERE pageId = ?1 AND ?2 IS NULL
  )`,
    values: [pageId, groupId],
  });
  return row?.position ?? 0;
}
