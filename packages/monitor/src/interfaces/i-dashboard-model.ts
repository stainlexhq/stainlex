import type { IDashboardCheck } from './i-dashboard-check.js';
import type { IDashboardUnavailableHistory } from './i-dashboard-unavailable-history.js';

/**
 * Everything the dashboard's pages show (F48 M17, design §4.7), built from the run history alone, so the same history
 * always gives the same pages.
 */
export interface IDashboardModel {
  /** Every `--history` value, in the order given. */
  histories: readonly string[];
  /** Every location with a readable summary, sorted. */
  locations: string[];
  /** The summaries that could not be read, in the order they were read. */
  unavailable: IDashboardUnavailableHistory[];
  /** The newest summary's `updatedAt`, ISO 8601 UTC; `null` when no run is recorded. */
  updatedAt: string | null;
  /** One entry per check in any summary: failing checks first, then by name. */
  checks: IDashboardCheck[];
}
