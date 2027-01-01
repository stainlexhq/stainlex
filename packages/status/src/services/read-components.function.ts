import type { IComponent } from '../interfaces/i-component.js';
import type { IComponentGroup } from '../interfaces/i-component-group.js';
import type { IComponentRow } from '../interfaces/i-component-row.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/**
 * Reads the components of a page, archived ones included (F50, appendix §A).
 *
 * @param reader - the store's reader, or a content write's own.
 * @param pageId - the page.
 * @returns the components in the page's order, those of one group together.
 */
export async function readComponents(reader: IStatusReader, pageId: string): Promise<IComponent[]> {
  const rows = await reader.readAll<IComponentRow>({
    sql: `SELECT component.id, component.groupId, component.name, component.description, component.position,
    component.startDate, component.ownStatus, componentStatusSpan.status AS shownStatus, component.isUptimeShown,
    component.isShownOnlyWhenDegraded, component.isAutomatic, component.isAutomaticTold, component.createdAt, component.updatedAt,
    component.archivedAt
  FROM component
  JOIN componentStatusSpan ON componentStatusSpan.componentId = component.id AND componentStatusSpan.endedAt IS NULL
  LEFT JOIN componentGroup ON componentGroup.id = component.groupId
  WHERE component.pageId = ?1
  ORDER BY COALESCE(componentGroup.position, component.position), component.groupId, component.position, component.id`,
    values: [pageId],
  });
  return rows.map((row) => ({
    ...row,
    isUptimeShown: row.isUptimeShown === 1,
    isShownOnlyWhenDegraded: row.isShownOnlyWhenDegraded === 1,
    isAutomatic: row.isAutomatic === 1,
    isAutomaticTold: row.isAutomaticTold === 1,
  }));
}

/**
 * Reads the groups of a page (F50, appendix §A).
 *
 * @param reader - the store's reader, or a content write's own.
 * @param pageId - the page.
 * @returns the groups in the page's order, empty ones included.
 */
export function readComponentGroups(
  reader: IStatusReader,
  pageId: string,
): Promise<IComponentGroup[]> {
  return reader.readAll<IComponentGroup>({
    sql: 'SELECT id, name, description, position, createdAt, updatedAt FROM componentGroup WHERE pageId = ?1 ORDER BY position, id',
    values: [pageId],
  });
}
