import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentRow, IIncidentUpdateRow } from '../interfaces/i-incident-row.js';
import type { IIncidentUpdateComponent } from '../interfaces/i-incident-update.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/** The columns every query of {@link IIncidentRow} names. */
export const incidentColumnsSql = `id, state, name, impact, impactOverride, origin, isAutomatic, isBackfilled, startedAt,
    createdAt, updatedAt, publishedAt, monitoringAt, resolvedAt`;

/**
 * Reads one incident with its components and its timeline (F50, appendix §A).
 *
 * @param reader - the store's reader, or a content write's own.
 * @param pageId - the page.
 * @param incidentId - the incident.
 * @returns the incident; `null` when the page has none with this id. Planned downtime is not an incident.
 */
export async function readIncident(
  reader: IStatusReader,
  pageId: string,
  incidentId: string,
): Promise<IIncident | null> {
  const [row] = await reader.readAll<IIncidentRow>({
    sql: `SELECT ${incidentColumnsSql} FROM incident WHERE id = ?1 AND pageId = ?2 AND kind = 'incident'`,
    values: [incidentId, pageId],
  });
  return row === undefined ? null : completeIncident(reader, row);
}

/**
 * Reads what belongs to an incident or a downtime besides its row: its components and its timeline.
 *
 * @param reader - the store's reader, or a content write's own.
 * @param row - the row, with no column but those of {@link incidentColumnsSql}.
 * @returns the whole incident.
 */
export async function completeIncident(
  reader: IStatusReader,
  row: IIncidentRow,
): Promise<IIncident> {
  const components = await reader.readAll<IClaimedStatus>({
    sql: 'SELECT componentId AS id, status FROM incidentComponent WHERE incidentId = ?1 ORDER BY rowid',
    values: [row.id],
  });
  // Of two updates with the same time, the one written later comes later.
  const updates = await reader.readAll<IIncidentUpdateRow>({
    sql: `SELECT id, state, body, displayAt, createdAt, editedAt, isPublic, componentsJson
  FROM incidentUpdate WHERE incidentId = ?1 ORDER BY displayAt, rowid`,
    values: [row.id],
  });
  return {
    ...row,
    isAutomatic: row.isAutomatic === 1,
    isBackfilled: row.isBackfilled === 1,
    components,
    updates: updates.map(({ componentsJson, isPublic, ...update }) => ({
      ...update,
      isPublic: isPublic === 1,
      components: JSON.parse(componentsJson) as IIncidentUpdateComponent[],
    })),
  };
}
