import type { IComponentCheck } from '../interfaces/i-component-check.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/**
 * Reads which checks watch the components on a page (F50, appendix §A, table `componentCheck`).
 *
 * @param reader - the store's reader, or a content write's own.
 * @param pageId - the page.
 * @returns the checks of every component that is not archived, by name. One check may watch several.
 */
export function readComponentChecks(
  reader: IStatusReader,
  pageId: string,
): Promise<IComponentCheck[]> {
  return reader.readAll<IComponentCheck>({
    sql: `SELECT componentId, checkName, fixedStatus FROM componentCheck JOIN component ON component.id = componentId
  WHERE pageId = ?1 AND archivedAt IS NULL ORDER BY checkName, componentId`,
    values: [pageId],
  });
}
