import type { ITemplate } from '../interfaces/i-template.js';
import type { ITemplateRow } from '../interfaces/i-template-row.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/**
 * Reads the templates of a page (F50, appendix §A, table `template`).
 *
 * @param reader - the store's reader, or a content write's own.
 * @param pageId - the page.
 * @returns the templates by name; the components are those the template was made with, archived ones included.
 */
export async function readTemplates(reader: IStatusReader, pageId: string): Promise<ITemplate[]> {
  const rows = await reader.readAll<ITemplateRow>({
    sql: `SELECT id, name, kind, title, body, state, componentIdsJson, isTold
  FROM template WHERE pageId = ?1 ORDER BY name, id`,
    values: [pageId],
  });
  return rows.map(({ componentIdsJson, isTold, ...row }) => ({
    ...row,
    componentIds: JSON.parse(componentIdsJson) as string[],
    isTold: isTold === 1,
  }));
}
