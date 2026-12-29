import { claimingIncidentsSql } from '../constants/claiming-states.constant.js';
import type { IIncidentClaim } from '../interfaces/i-incident-claim.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/**
 * Reads what open incidents and running downtime claim for the components of a page (F50, design part 1 §4.3).
 *
 * @param reader - the store's reader, or a content write's own.
 * @param pageId - the page.
 * @returns the claims, those of the latest incident first.
 */
export function readIncidentClaims(
  reader: IStatusReader,
  pageId: string,
): Promise<IIncidentClaim[]> {
  return reader.readAll<IIncidentClaim>({
    sql: `SELECT incidentComponent.componentId, incidentComponent.status, incident.id AS incidentId, incident.kind,
    incident.name
  FROM incident JOIN incidentComponent ON incidentComponent.incidentId = incident.id
  WHERE ${claimingIncidentsSql}
  ORDER BY incident.startedAt DESC, incident.id, incidentComponent.rowid`,
    values: [pageId],
  });
}
