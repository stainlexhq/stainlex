import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IIncidentListEntry } from '../interfaces/i-incident-list-entry.js';
import type { IIncidentListQuery } from '../interfaces/i-incident-list-query.js';
import type { IIncidentListRow } from '../interfaces/i-incident-list-row.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/** The components an incident or a downtime is about, as JSON in the order they were named. */
export const componentsJsonSql = `(SELECT json_group_array(json_object('id', componentId, 'status', status)) FROM (
      SELECT componentId, status FROM incidentComponent WHERE incidentId = incident.id ORDER BY rowid
    )) AS componentsJson`;

/**
 * Reads some incidents of a page without their timelines (F50, design appendix §D, screen 3). Planned downtime is not among
 * them.
 *
 * @param reader - the store's reader.
 * @param pageId - the page.
 * @param query - which ones.
 * @returns the incidents, the one that began last first.
 */
export async function readIncidentList(
  reader: IStatusReader,
  pageId: string,
  { states, limit, after, titlePart }: IIncidentListQuery,
): Promise<IIncidentListEntry[]> {
  const rows = await reader.readAll<IIncidentListRow>({
    sql: `SELECT id, name, state, impact, impactOverride, startedAt, resolvedAt,
    (SELECT max(displayAt) FROM incidentUpdate WHERE incidentId = incident.id AND isPublic = 1) AS lastUpdateAt,
    ${componentsJsonSql}
  FROM incident
  WHERE pageId = ?1 AND kind = 'incident' AND state IN (SELECT value FROM json_each(?2))
    AND (?3 IS NULL OR (startedAt, id) < (?3, ?4))
    AND (?6 IS NULL OR instr(lower(name), lower(?6)) > 0)
  ORDER BY startedAt DESC, id DESC LIMIT ?5`,
    values: [
      ...[pageId, JSON.stringify(states), after?.startedAt ?? null, after?.id ?? null, limit],
      titlePart ?? null,
    ],
  });
  return rows.map(({ componentsJson, ...entry }) => ({
    ...entry,
    components: JSON.parse(componentsJson) as IClaimedStatus[],
  }));
}
