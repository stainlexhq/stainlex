import type { ILinkedPage } from '../interfaces/i-linked-page.js';
import type { ILinkedPageRead } from '../interfaces/i-linked-page-read.js';
import type { ILinkedPageRow } from '../interfaces/i-linked-page-row.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/**
 * Reads the list of other status pages of a page (F50, hub design H3.1).
 *
 * @param reader - the store's reader, or a content write's own.
 * @param pageId - the page.
 * @returns the lines in the page's order.
 */
export async function readLinkedPages(
  reader: IStatusReader,
  pageId: string,
): Promise<ILinkedPage[]> {
  const rows = await reader.readAll<ILinkedPageRow>({
    sql: `SELECT id, name, url, groupName, position, logoKey, isRead, createdAt, updatedAt
  FROM linkedPage WHERE pageId = ?1 ORDER BY position, id`,
    values: [pageId],
  });
  return rows.map((row) => ({ ...row, isRead: row.isRead === 1 }));
}

/**
 * Reads what the reads found of the lines of a page (F50, hub design H3.1).
 *
 * @param reader - the store's reader.
 * @param pageId - the page.
 * @returns a row for each line that has been tried, in the order of the lines.
 */
export function readLinkedPageReads(
  reader: IStatusReader,
  pageId: string,
): Promise<ILinkedPageRead[]> {
  return reader.readAll<ILinkedPageRead>({
    sql: `SELECT linkedPageRead.* FROM linkedPageRead JOIN linkedPage ON linkedPage.id = linkedPageRead.linkedPageId
  WHERE linkedPage.pageId = ?1 ORDER BY linkedPage.position, linkedPage.id`,
    values: [pageId],
  });
}
