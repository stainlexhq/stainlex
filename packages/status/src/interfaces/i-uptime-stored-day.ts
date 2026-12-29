/**
 * A whole day whose downtime is stored as totals: what uptime reads of a `componentDay` row (F50, appendix §A).
 */
export interface IUptimeStoredDay {
  /** The day in the page's zone, as `YYYY-MM-DD`. */
  readonly day: string;
  /** Seconds of major outage. */
  readonly majorSeconds: number;
  /** Seconds of partial outage. */
  readonly partialSeconds: number;
}
