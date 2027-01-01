import type { IPageTimeZoneRow } from '../interfaces/i-page-time-zone-row.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/**
 * Reads the zone the page's days are cut in.
 *
 * @param reader - the write's reader.
 * @param pageId - the page.
 * @returns the IANA zone.
 */
export async function readPageTimeZone(reader: IStatusReader, pageId: string): Promise<string> {
  const [page] = await reader.readAll<IPageTimeZoneRow>({
    sql: 'SELECT timeZone FROM page WHERE id = ?1',
    values: [pageId],
  });
  return page?.timeZone ?? 'UTC';
}
