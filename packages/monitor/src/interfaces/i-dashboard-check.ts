import type { IAlertClaim } from './i-alert-claim.js';
import type { IDashboardAlertRun } from './i-dashboard-alert-run.js';
import type { IDashboardCheckLocation } from './i-dashboard-check-location.js';
import type { IDashboardLastFailure } from './i-dashboard-last-failure.js';
import type { IDashboardUptime } from './i-dashboard-uptime.js';
import type { IRunHistoryCheckFacts } from './i-run-history-check-facts.js';
import type { IRunFailureDetail } from './i-run-failure-detail.js';

/**
 * One check of the dashboard, merged over every location (F48 M17, design §4.7): an index row and a check page.
 */
export interface IDashboardCheck {
  /** The check file's path, description, schedule and alert names, from the newest summary that holds the check (ruling R35). */
  facts: IRunHistoryCheckFacts;
  /** The check's name, which also names its page, `checks/<name>.html`. */
  name: string;
  /** Whether its newest run failed in any location. */
  isFailing: boolean;
  /** One entry per location of the dashboard, in the dashboard's location order. */
  locations: IDashboardCheckLocation[];
  /** One uptime counting every run in every location (the maintainer's choice of 2026-12-18). */
  uptime: IDashboardUptime;
  /** The p95 over the newest UTC day, every location's latency counted together; as `IDashboardCheckLocation.p95Ms`. */
  p95Ms: number | null;
  /** The newest failure in any location; `null` when none is recorded. */
  lastFailure: IDashboardLastFailure | null;
  /** The open quorum claim's sequence, from any location's summary; `null` when none is open. */
  openClaim: number | null;
  /**
   * The check's newest quorum claims, newest first (design 2 §7.5): which location sent each change, and when. Empty
   * with no quorum, or when the claims cannot be read.
   */
  claims: IAlertClaim[];
  /** The newest `dashboardFailureDetailKept` failure details over every location, newest first. */
  failures: IRunFailureDetail[];
  /**
   * The runs whose kept deliveries named the check, over every location, newest first; empty when the summaries hold
   * none, such as a summary written before deliveries were kept.
   */
  alertRuns: IDashboardAlertRun[];
}
