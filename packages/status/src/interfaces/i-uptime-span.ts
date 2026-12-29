/** The statuses a component can show, best first; task 1724's enum replaces this list. */
export type UptimeSpanStatus =
  'operational' | 'underMaintenance' | 'degradedPerformance' | 'partialOutage' | 'majorOutage';

/**
 * A stretch of time in which a component showed one status: what uptime reads of a `componentStatusSpan` row (F50,
 * appendix §A).
 */
export interface IUptimeSpan {
  /** The status shown. */
  readonly status: UptimeSpanStatus;
  /** When it began, in milliseconds since 1970. */
  readonly startedAt: number;
  /** When it ended, in milliseconds since 1970; `null` while it lasts. */
  readonly endedAt: number | null;
}
