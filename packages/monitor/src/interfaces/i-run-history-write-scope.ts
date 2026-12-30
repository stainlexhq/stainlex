import type { IRunHistoryProgress } from './i-run-history-progress.js';
import type { IRunHistoryScope } from './i-run-history-scope.js';

/**
 * Where and how one write of a run's history goes, with what the run wrote before it (F50, appendix 2 §G).
 */
export interface IRunHistoryWriteScope extends IRunHistoryScope {
  /** What the run has written of its history so far; new for a run's only write. */
  progress: IRunHistoryProgress;
}
