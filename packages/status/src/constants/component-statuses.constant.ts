import { ComponentStatus } from '../enums/component-status.enum.js';

/**
 * The statuses of a component, the worst first (F50, design part 1 §4.3).
 *
 * @remarks
 * The order is that of Statuspage's rules for the overall status, which look for an outage first, then for degraded
 * performance, then for maintenance (raw 15 §2.2). So a component that fails during its maintenance shows the failure.
 */
export const componentStatusesFromWorst: readonly ComponentStatus[] = [
  ComponentStatus.majorOutage,
  ComponentStatus.partialOutage,
  ComponentStatus.degradedPerformance,
  ComponentStatus.underMaintenance,
  ComponentStatus.operational,
];

/** The statuses that count as downtime, as in Statuspage's formula (F50, design part 2 §8.4). */
export const downtimeStatuses: readonly ComponentStatus[] = [
  ComponentStatus.majorOutage,
  ComponentStatus.partialOutage,
];

/** The same as a list in SQL. */
export const downtimeStatusesSql = downtimeStatuses.map((status) => `'${status}'`).join(', ');

/** SQL that turns the column `status` into a number, 0 for the worst. */
export const statusBadnessSql = `CASE status ${componentStatusesFromWorst
  .map((status, place) => `WHEN '${status}' THEN ${String(place)}`)
  .join(' ')} END`;

/** What `componentClaim.claimedBy` holds for a status set by hand; else it holds an incident's id, which is longer. */
export const claimedByHand = 'hand';
