import type { IRandom } from '@stainlex/writer-kit';

import { claimingStates } from '../constants/claiming-states.constant.js';
import { componentStatusesFromWorst } from '../constants/component-statuses.constant.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import { createStatusId } from './status-id.function.js';

/** A status as a number, 0 for the worst. */
const badnessSql = `CASE status ${componentStatusesFromWorst
  .map((status, place) => `WHEN '${status}' THEN ${String(place)}`)
  .join(' ')} END`;

/** Both kinds are named so that the index `incidentByState` finds the few open ones among years of incidents. */
const claimingIncidentsSql = `incident.pageId = ?1 AND incident.kind IN ('incident', 'maintenance')
    AND incident.state IN (${claimingStates.map((state) => `'${state}'`).join(', ')})`;

/**
 * The status each component of page `?1` should show: the worst of its own and the open claims.
 *
 * `status` is no aggregate and no group key. SQLite takes it from the row that has the minimum, which it documents:
 * https://www.sqlite.org/lang_select.html#bareagg (retrieved 2026-12-29).
 */
const shownStatusSql = `WITH claim (componentId, status) AS (
  SELECT id, ownStatus FROM component WHERE pageId = ?1
  UNION ALL
  SELECT incidentComponent.componentId, incidentComponent.status
  FROM incident JOIN incidentComponent ON incidentComponent.incidentId = incident.id
  WHERE ${claimingIncidentsSql}
), shown (componentId, status, badness) AS (
  SELECT componentId, status, MIN(${badnessSql}) FROM claim GROUP BY componentId
)`;

/**
 * Keeps `componentStatusSpan`, the record of what each component showed and when (F50, design part 1 §4.3).
 *
 * @remarks
 * **Every content write that touches a component's own status, an incident's state or its claims ends with
 * {@link ComponentStatusService.toSpanStatements}.** The statements work the shown status out from the tables as the rest
 * of the batch has left them. So a caller writes its own rows and nothing about the status: it cannot forget a second
 * incident that still claims the component.
 *
 * Archived components are included: each component has one open span for as long as it exists.
 */
export class ComponentStatusService {
  /** @param random - for the spans' ids. */
  constructor(private readonly random: IRandom) {}

  /**
   * Makes the statements that bring the spans in line with the claims: they end the open span of each component whose
   * shown status has changed, and open one for each component that has none.
   *
   * @remarks
   * A clock can be behind the one that made the last change, on a second server or after a correction. The change then
   * counts from that last change, so that spans never overlap and never leave a gap.
   *
   * @param pageId - the page.
   * @param atMs - the time of the change, from the write's context.
   * @returns the statements, for the end of the batch.
   */
  toSpanStatements(pageId: string, atMs: number): IStatusStatement[] {
    return [
      {
        sql: `${shownStatusSql}
UPDATE componentStatusSpan SET endedAt = MAX(startedAt, ?2) FROM shown
WHERE componentStatusSpan.componentId = shown.componentId AND endedAt IS NULL
  AND componentStatusSpan.status <> shown.status`,
        values: [pageId, atMs],
      },
      {
        sql: `${shownStatusSql}
INSERT INTO componentStatusSpan (id, componentId, status, startedAt)
SELECT ?3 || '-' || shown.componentId, shown.componentId, shown.status, MAX(?2, COALESCE(
  (SELECT MAX(endedAt) FROM componentStatusSpan WHERE componentId = shown.componentId), ?2))
FROM shown
WHERE NOT EXISTS (
  SELECT 1 FROM componentStatusSpan WHERE componentId = shown.componentId AND endedAt IS NULL)`,
        values: [pageId, atMs, createStatusId(this.random)],
      },
    ];
  }
}
