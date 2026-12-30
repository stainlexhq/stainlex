import type { IStatusReader } from '../ports/status-reader.port.js';

/** The revision that a change made. */
interface IMarkedRevisionRow {
  revision: number;
}

/**
 * Finds the change that `publish.json` names in the change log of this database.
 *
 * @param reader - reads the database.
 * @param pageId - the page.
 * @param mark - the change's mark; `null` for a page that nobody had changed when it was published.
 * @returns the page's revision that the change made here, which is 0 for `null`. `null` when the log does not have it: then the
 *   page was published from another database, or from a later state of this one.
 */
export async function readMarkedRevision(
  reader: IStatusReader,
  pageId: string,
  mark: string | null,
): Promise<number | null> {
  if (mark === null) return 0;
  const [change] = await reader.readAll<IMarkedRevisionRow>({
    sql: "SELECT json_extract(detailJson, '$.revision') AS revision FROM change WHERE mark = ?1 AND pageId = ?2",
    values: [mark, pageId],
  });
  return change?.revision ?? null;
}
