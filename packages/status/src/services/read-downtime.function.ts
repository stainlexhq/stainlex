import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeRow } from '../interfaces/i-downtime-row.js';
import type { IDowntimeSteps } from '../interfaces/i-downtime-steps.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { completeIncident, incidentColumnsSql } from './read-incident.function.js';

/**
 * Reads one planned downtime with its components and its timeline (F50, appendix §A).
 *
 * @param reader - the store's reader, or a content write's own.
 * @param pageId - the page.
 * @param downtimeId - the downtime.
 * @returns the downtime; `null` when the page has none with this id. An incident is not planned downtime.
 */
export async function readDowntime(
  reader: IStatusReader,
  pageId: string,
  downtimeId: string,
): Promise<IDowntime | null> {
  const [row] = await reader.readAll<IDowntimeRow>({
    sql: `SELECT ${incidentColumnsSql}, scheduledFor, scheduledUntil, stepsJson
  FROM incident WHERE id = ?1 AND pageId = ?2 AND kind = 'maintenance'`,
    values: [downtimeId, pageId],
  });
  if (row === undefined) return null;
  const { scheduledFor, scheduledUntil, stepsJson, ...incidentRow } = row;
  const steps = JSON.parse(stepsJson) as IDowntimeSteps;
  const incident = await completeIncident(reader, incidentRow);
  return { ...incident, scheduledFor, scheduledUntil, steps };
}
