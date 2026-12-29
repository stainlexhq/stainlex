import { downtimeMoves, finalDowntimeStates } from '../constants/downtime-moves.constant.js';
import type { IDowntimeFields } from '../interfaces/i-downtime-fields.js';
import type { IDowntimeOverlap } from '../interfaces/i-downtime-overlap.js';
import type { IDowntimeOverlapRow } from '../interfaces/i-downtime-row.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';

/** The states of downtime that is still to come or going on, as SQL. */
const openStatesSql = [...new Set(downtimeMoves.flatMap(({ to }) => to))]
  .filter((state) => !finalDowntimeStates.includes(state))
  .map((state) => `'${state}'`)
  .join(', ');

/**
 * Finds other downtime on the same components at the same time, so that a person sees it before they save (F50, design part
 * 2 §8.1, point 4).
 *
 * @remarks
 * It informs and never refuses: two teams may well work on one component in the same night, and each gives up its own claim
 * only.
 */
export class DowntimeOverlapService {
  /** @param store - reads the page. */
  constructor(private readonly store: IStatusStore) {}

  /**
   * Lists the downtime that a window overlaps with.
   *
   * @param pageId - the page.
   * @param planned - the window and the components. A window that begins as another ends does not overlap with it.
   * @param ownId - the downtime that is being changed, which does not overlap with itself; `null` for a new one.
   * @returns the others that are not over, the earliest first, by their planned windows.
   */
  async listOverlaps(
    pageId: string,
    { scheduledFor, scheduledUntil, componentIds }: Omit<IDowntimeFields, 'name' | `is${string}`>,
    ownId: string | null,
  ): Promise<IDowntimeOverlap[]> {
    const rows = await this.store.reader.readAll<IDowntimeOverlapRow>({
      sql: `SELECT incident.id, name, scheduledFor, scheduledUntil, componentId
  FROM incident JOIN incidentComponent ON incidentComponent.incidentId = incident.id
  WHERE pageId = ?1 AND kind = 'maintenance' AND state IN (${openStatesSql})
    AND scheduledFor < ?3 AND scheduledUntil > ?2 AND incident.id IS NOT ?5
    AND componentId IN (SELECT value FROM json_each(?4))
  ORDER BY scheduledFor, incident.id, componentId`,
      values: [pageId, scheduledFor, scheduledUntil, JSON.stringify(componentIds), ownId],
    });
    return [...Map.groupBy(rows, ({ id }) => id).values()].flatMap((shared) =>
      shared.slice(0, 1).map(({ componentId: _, ...downtime }) => ({
        ...downtime,
        componentIds: shared.map(({ componentId }) => componentId),
      })),
    );
  }
}
