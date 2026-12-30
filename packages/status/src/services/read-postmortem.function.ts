import type { IPostmortemRow } from '../interfaces/i-postmortem-row.js';
import type { IStatusReader } from '../ports/status-reader.port.js';

/**
 * Reads the postmortem of an incident (F50, appendix §A).
 *
 * @param reader - the store's reader, or a content write's own.
 * @param pageId - the page.
 * @param incidentId - the incident.
 * @returns it with the state of the incident; `null` when the page has no such incident. Planned downtime has none.
 */
export async function readPostmortem(
  reader: IStatusReader,
  pageId: string,
  incidentId: string,
): Promise<IPostmortemRow | null> {
  const [row] = await reader.readAll<IPostmortemRow>({
    sql: `SELECT state, postmortemText AS text, postmortemPublishedAt AS publishedAtMs FROM incident
  WHERE id = ?1 AND pageId = ?2 AND kind = 'incident'`,
    values: [incidentId, pageId],
  });
  return row ?? null;
}
