/**
 * One component's uptime over one month (F50, design part 2 §8.4).
 */
export interface IUptimeMonth {
  /** The month in the page's zone, as `YYYY-MM`. */
  readonly month: string;
  /** The uptime in per cent, as `UptimeService.workOutPercent` gives it; `null` with no information. */
  readonly percent: number | null;
}
