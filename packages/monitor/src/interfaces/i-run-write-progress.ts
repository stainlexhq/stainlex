import type { IDocumentProgress } from './i-document-progress.js';
import type { IRunHistoryProgress } from './i-run-history-progress.js';

/**
 * What one run has written so far (F50, appendix 2 §G). The writes change it.
 */
export interface IRunWriteProgress {
  /** Where the run stands with the state. */
  state: IDocumentProgress;
  /** What it has written of its history. */
  history: IRunHistoryProgress;
  /** When its last partial write ended; `null` before the first. */
  lastWriteEndedAt: Date | null;
}
