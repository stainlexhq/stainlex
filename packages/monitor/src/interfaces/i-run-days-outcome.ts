import type { IDiagnostic } from '@stainlex/diagnostics';

import type { IRunHistorySummary } from './i-run-history-summary.js';

/**
 * What a run did with its day and the days its location's summary held (F50, appendix 2 §G).
 */
export interface IRunDaysOutcome {
  /** The summary as it was before the run, without the days that are in daily files now; `null` when there was none. */
  summary: IRunHistorySummary | null;
  /** Whether the run is to be counted in the summary, because the store has no place for daily files yet. */
  isCountedInSummary: boolean;
  /** The Warnings raised. */
  warnings: IDiagnostic[];
}
