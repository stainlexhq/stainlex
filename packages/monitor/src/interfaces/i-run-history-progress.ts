import type { IDocumentProgress } from './i-document-progress.js';
import type { IRunDayProgress } from './i-run-day-progress.js';
import type { IRunHistorySummaryRead } from './i-run-history-summary-read.js';
import type { IStatusFeedRead } from './i-status-feed-read.js';

/**
 * What a run has written of its history so far, so that writing it again replaces and never adds (F50, appendix 2 §G).
 * The writes change it.
 */
export interface IRunHistoryProgress {
  /** Whether a stored record of this run's id is, or may be, the run's own, so the next write replaces it. */
  isRecordOwn: boolean;
  /** Each failure detail the run tried to write, by check name, and whether it is stored. */
  isDetailStoredByName: Map<string, boolean>;
  /** The location's summary as it was before this run, which every write folds the run into; `null` until it is read. */
  summaryBefore: IRunHistorySummaryRead | null;
  /** Where the run stands with the summary. */
  summary: IDocumentProgress;
  /** What it has counted in its daily file. */
  day: IRunDayProgress;
  /** The location's status feed as it was before this run, which every write folds the run into; `null` until read. */
  feedBefore: IStatusFeedRead | null;
}
