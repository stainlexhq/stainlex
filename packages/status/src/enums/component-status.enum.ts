/**
 * The five statuses of a component (F50, SP-10), with Statuspage's own names as values: the database and `/api/v2` hold
 * them.
 *
 * @remarks
 * Source: https://support.atlassian.com/statuspage/docs/what-is-a-component/ and https://developer.statuspage.io/, both in
 * raw 15 §2.1, retrieved 2026-12-28. Which of two is worse is in `componentStatusesFromWorst`.
 */
export enum ComponentStatus {
  /** It works. */
  operational = 'operational',
  /** Planned work is being done on it. */
  underMaintenance = 'under_maintenance',
  /** It works, but slowly or not well. */
  degradedPerformance = 'degraded_performance',
  /** It fails for some. */
  partialOutage = 'partial_outage',
  /** It fails. */
  majorOutage = 'major_outage',
}
