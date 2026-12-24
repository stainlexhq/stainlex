/**
 * A check's uptime over the dashboard's three windows (F48 M17, design §4.7): the share of its runs that passed, a
 * skipped run counting against it and a missed run not counted. Each is a fraction from 0 to 1, or `null` when the
 * window holds no run.
 */
export interface IDashboardUptime {
  /** Over the newest UTC day of the history. */
  lastDay: number | null;
  /** Over the newest 7 UTC days. */
  lastWeek: number | null;
  /** Over the newest 30 UTC days. */
  lastMonth: number | null;
}
