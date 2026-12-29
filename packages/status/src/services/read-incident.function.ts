import type { IIncident } from '../interfaces/i-incident.js';
import type {
  IIncidentComponentRow,
  IIncidentParts,
  IIncidentRow,
  IIncidentUpdateRow,
} from '../interfaces/i-incident-row.js';
import type { IIncidentUpdateComponent } from '../interfaces/i-incident-update.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/** The columns every query of {@link IIncidentRow} names. */
export const incidentColumnsSql = `id, state, name, impact, impactOverride, origin, isAutomatic, isBackfilled, startedAt,
    createdAt, updatedAt, publishedAt, monitoringAt, resolvedAt, metadataJson`;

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
  return toIncident(row, await readIncidentParts(reader, [row.id]));
}

/**
 * Reads the components and the timelines of several incidents or downtimes, with two queries however many there are.
 *
 * @param reader - the store's reader, or a content write's own.
 * @param ids - which ones.
 * @returns what belongs to them, by their ids.
 */
export async function readIncidentParts(
  reader: IStatusReader,
  ids: readonly string[],
): Promise<IIncidentParts> {
  const idsJson = JSON.stringify(ids);
  const components = await reader.readAll<IIncidentComponentRow>({
    sql: `SELECT incidentId, componentId AS id, status FROM incidentComponent
  WHERE incidentId IN (SELECT value FROM json_each(?1)) ORDER BY rowid`,
    values: [idsJson],
  });
  // Of two updates with the same time, the one written later comes later.
  const updates = await reader.readAll<IIncidentUpdateRow>({
    sql: `SELECT incidentId, id, state, body, displayAt, createdAt, editedAt, isPublic, isTellingWanted, componentsJson
  FROM incidentUpdate WHERE incidentId IN (SELECT value FROM json_each(?1)) ORDER BY displayAt, rowid`,
    values: [idsJson],
  });
  return {
    components: Map.groupBy(components, ({ incidentId }) => incidentId),
    updates: Map.groupBy(updates, ({ incidentId }) => incidentId),
  };
}

/**
 * Puts an incident or a downtime together.
 *
 * @param row - its row, with no column but those of {@link incidentColumnsSql}.
 * @param parts - what {@link readIncidentParts} read.
 * @returns the whole incident.
 */
export function toIncident(row: IIncidentRow, { components, updates }: IIncidentParts): IIncident {
  return {
    ...row,
    isAutomatic: row.isAutomatic === 1,
    isBackfilled: row.isBackfilled === 1,
    components: (components.get(row.id) ?? []).map(({ id, status }) => ({ id, status })),
    updates: (updates.get(row.id) ?? []).map(
      ({ incidentId: _, componentsJson, isPublic, isTellingWanted, ...update }) => ({
        ...update,
        isPublic: isPublic === 1,
        isTellingWanted: isTellingWanted === 1,
        components: JSON.parse(componentsJson) as IIncidentUpdateComponent[],
      }),
    ),
  };
}
