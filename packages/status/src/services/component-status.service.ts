import type { IRandom } from '@stainlex/writer-kit';

import { claimingStates } from '../constants/claiming-states.constant.js';
import { claimedByHand, statusBadnessSql } from '../constants/component-statuses.constant.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import { createStatusId } from './status-id.function.js';

/** Both kinds are named so that the index `incidentByState` finds the few open ones among years of incidents. */
const claimingIncidentsSql = `incident.pageId = ?1 AND incident.kind IN ('incident', 'maintenance')
    AND incident.state IN (${claimingStates.map((state) => `'${state}'`).join(', ')})`;

/** What is claimed for the components of page `?1` as the tables are now: by hand, and by what is open. */
const presentClaimSql = `WITH claim (componentId, claimedBy, status) AS (
  SELECT id, '${claimedByHand}', ownStatus FROM component WHERE pageId = ?1
  UNION ALL
  SELECT incidentComponent.componentId, incident.id, incidentComponent.status
  FROM incident JOIN incidentComponent ON incidentComponent.incidentId = incident.id
  WHERE ${claimingIncidentsSql}
)`;

/** @returns the last moment at which a component's claims changed, for a component given as SQL. */
function toLastMomentSql(componentIdSql: string): string {
  return `(SELECT MAX(COALESCE(earlier.endedAt, earlier.startedAt)) FROM componentClaim AS earlier
    WHERE earlier.componentId = ${componentIdSql})`;
}

/**
 * The status each component of page `?1` should show: the worst that is claimed for it.
 *
 * `status` is no aggregate and no group key. SQLite takes it from the row that has the minimum, which it documents:
 * https://www.sqlite.org/lang_select.html#bareagg (retrieved 2026-12-29).
 */
const shownStatusSql = `WITH shown (componentId, status, badness) AS (
  SELECT componentId, status, MIN(${statusBadnessSql}) FROM componentClaim
  WHERE endedAt IS NULL AND componentId IN (SELECT id FROM component WHERE pageId = ?1)
  GROUP BY componentId
)`;

/**
 * Keeps the record of what was claimed for each component, `componentClaim`, and of what it showed, `componentStatusSpan`
 * (F50, design part 1 §4.3).
 *
 * @remarks
 * **Every content write that touches a component's own status, an incident's state or its claims ends with
 * {@link ComponentStatusService.toSpanStatements}.** The statements work the shown status out from the tables as the rest
 * of the batch has left them. So a caller writes its own rows and nothing about the status: it cannot forget a second
 * incident that still claims the component.
 *
 * What it writes starts now. A claim that starts or ends in the past goes through `ComponentHistoryService` first.
 *
 * Archived components are included: each component has one open span for as long as it exists.
 */
export class ComponentStatusService {
  /** @param random - for the spans' ids. */
  constructor(private readonly random: IRandom) {}

  /**
   * Makes the statements that bring the claims and the spans in line with the tables: they end what is no longer claimed or
   * shown, and open what is new.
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
        sql: `${presentClaimSql}
UPDATE componentClaim SET endedAt = MAX(?2, ${toLastMomentSql('componentClaim.componentId')})
WHERE endedAt IS NULL AND componentId IN (SELECT id FROM component WHERE pageId = ?1)
  AND (componentId, claimedBy, status) NOT IN (SELECT componentId, claimedBy, status FROM claim)`,
        values: [pageId, atMs],
      },
      {
        sql: `${presentClaimSql}
INSERT INTO componentClaim (componentId, claimedBy, status, startedAt)
SELECT componentId, claimedBy, status, MAX(?2, COALESCE(${toLastMomentSql('claim.componentId')}, ?2))
FROM claim
WHERE (componentId, claimedBy) NOT IN (
  SELECT componentId, claimedBy FROM componentClaim WHERE endedAt IS NULL)`,
        values: [pageId, atMs],
      },
      {
        sql: `${shownStatusSql}
UPDATE componentStatusSpan SET endedAt = ${toLastMomentSql('shown.componentId')} FROM shown
WHERE componentStatusSpan.componentId = shown.componentId AND endedAt IS NULL
  AND componentStatusSpan.status <> shown.status`,
        values: [pageId],
      },
      {
        sql: `${shownStatusSql}
INSERT INTO componentStatusSpan (id, componentId, status, startedAt)
SELECT ?2 || '-' || shown.componentId, shown.componentId, shown.status, ${toLastMomentSql('shown.componentId')}
FROM shown
WHERE NOT EXISTS (
  SELECT 1 FROM componentStatusSpan WHERE componentId = shown.componentId AND endedAt IS NULL)`,
        values: [pageId, createStatusId(this.random)],
      },
    ];
  }
}
