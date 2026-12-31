/**
 * Whole days whose downtime is stored as totals: what uptime reads of `componentDay` (F50, appendix §A).
 */
export interface IUptimeStoredDay {
  /** The day in the page's zone, as `YYYY-MM-DD`; of several days the first. */
  readonly day: string;
  /** How many days next to each other had this same downtime, each by itself; one when it is left out. */
  readonly dayCount?: number;
  /** Seconds of major outage. */
  readonly majorSeconds: number;
  /** Seconds of partial outage. */
  readonly partialSeconds: number;
}
