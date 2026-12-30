import type { IRunCompletionScope } from './i-run-completion-scope.js';
import type { IRunWriteProgress } from './i-run-write-progress.js';

/**
 * The scope of a run that writes while its checks go (F50, appendix 2 §G).
 */
export interface IPartialRunScope extends IRunCompletionScope {
  /** What the run has written so far. */
  progress: IRunWriteProgress;
}
