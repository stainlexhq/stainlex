import { EventKind } from '../enums/event-kind.enum.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeRow } from '../interfaces/i-downtime-row.js';
import type { IDowntimeSteps } from '../interfaces/i-downtime-steps.js';
import type { IEventQuery } from '../interfaces/i-event-query.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import { incidentColumnsSql, readIncidentParts, toIncident } from './read-incident.function.js';

/** A row of either kind. */
interface IEventRow extends IDowntimeRow {
  kind: EventKind;
}

const columnsSql = `${incidentColumnsSql}, kind, scheduledFor, scheduledUntil, stepsJson`;

/**
 * Reads incidents and planned downtime together, whole ones, for whoever knows only their ids, as the API does (F50, design
 * appendix §D). Whether a reader may see one is for the caller to say: drafts are among them when their states are asked for.
 */
export class EventReadService {
  /** @param store - reads the page. */
  constructor(private readonly store: IStatusStore) {}

  /**
   * Reads one incident or downtime with its timeline.
   *
   * @param pageId - the page.
   * @param id - which one.
   * @returns it, a downtime with its window and its steps; `null` when there is none.
   */
  async read(pageId: string, id: string): Promise<IIncident | IDowntime | null> {
    const [event = null] = await this.readAll({
      sql: `SELECT ${columnsSql} FROM incident WHERE id = ?1 AND pageId = ?2`,
      values: [id, pageId],
    });
    return event;
  }

  /**
   * Lists some of them with their timelines.
   *
   * @param pageId - the page.
   * @param query - which ones.
   * @returns them, the newest start first, a downtime by its planned start: the order of the `/api/v2` files. A cancelled
   *   downtime is also found by "completed", which those files call it.
   */
  list(
    pageId: string,
    { states, text = '', offset, limit }: IEventQuery,
  ): Promise<Array<IIncident | IDowntime>> {
    // Not LIKE: D1 takes no pattern of more than 50 bytes.
    return this.readAll({
      sql: `SELECT ${columnsSql} FROM incident
  WHERE pageId = ?1 AND state IN (SELECT value FROM json_each(?2)) AND (
    ?3 = '' OR instr(lower(name), lower(?3)) > 0
    OR instr(CASE state WHEN 'cancelled' THEN 'completed' ELSE state END, lower(?3)) > 0
    OR instr(lower(postmortemText), lower(?3)) > 0
    OR EXISTS (SELECT 1 FROM incidentUpdate
      WHERE incidentId = incident.id AND isPublic = 1 AND instr(lower(body), lower(?3)) > 0)
  )
  ORDER BY COALESCE(scheduledFor, startedAt) DESC, id LIMIT ?4 OFFSET ?5`,
      values: [pageId, JSON.stringify(states), text, limit, offset],
    });
  }

  /** Reads the rows a statement gives, and what belongs to them. */
  private async readAll(statement: IStatusStatement): Promise<Array<IIncident | IDowntime>> {
    const { reader } = this.store;
    const rows = await reader.readAll<IEventRow>(statement);
    if (rows.length === 0) return [];
    const parts = await readIncidentParts(
      reader,
      rows.map(({ id }) => id),
    );
    return rows.map(({ kind, scheduledFor, scheduledUntil, stepsJson, ...row }) => {
      const incident = toIncident(row, parts);
      if (kind === EventKind.incident) return incident;
      const steps = JSON.parse(stepsJson) as IDowntimeSteps;
      return { ...incident, scheduledFor, scheduledUntil, steps };
    });
  }
}
