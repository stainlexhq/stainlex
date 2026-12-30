import type { IClock } from '@stainlex/writer-kit';

import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import type { ITimer } from '../ports/timer.port.js';
import type { IRedactionSet } from './i-redaction-set.js';
import type { IRunHistoryProgress } from './i-run-history-progress.js';

/**
 * Where and how a run's history is written (F48 M17, design §4.4 and §4.5).
 */
export interface IRunHistoryScope {
  /** The store `--history` names. */
  store: IRunHistoryStore;
  /** The `--history` value, as the diagnostics' file. */
  history: string;
  /** Whole UTC days of run records kept and shown: `history.keepDays`, else `defaultHistoryKeepDays`. */
  keepDays: number;
  /** Failure details kept per check: `history.failureDetailKept`, else `defaultFailureDetailKept`. */
  failureDetailKept: number;
  /** The only source of today's UTC day, for the once-a-day prune. */
  clock: IClock;
  /** Waits before a daily file is written again that the store takes no more writes of for now. */
  timer: ITimer;
  /** The run's secrets, removed from every diagnostic message. */
  redactionSet: IRedactionSet;
  /** What the run has written of its history already; absent when it has written nothing (F50, appendix 2 §G). */
  progress?: IRunHistoryProgress;
  /**
   * Set while the run's checks still go: this write is not the run's last, and once the signal aborts it makes no
   * further store call (F50, appendix 2 §G).
   */
  partialSignal?: AbortSignal | undefined;
}
