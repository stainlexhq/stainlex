import type { IDashboardSummarySource } from './i-dashboard-summary-source.js';
import type { IDashboardUnavailableHistory } from './i-dashboard-unavailable-history.js';

/**
 * The summaries the dashboard is built from, and what of the history could not be read.
 */
export interface IDashboardSources {
  /** The readable summaries, each with the store it came from. */
  sources: IDashboardSummarySource[];
  /** The summaries, checks and daily files left out. */
  unavailable: IDashboardUnavailableHistory[];
}
