import type { IClock } from '@stainlex/writer-kit';

import type { IRunHistoryStore } from '../ports/run-history-store.port.js';
import type { IRedactionSet } from './i-redaction-set.js';

/**
 * Where and how a run's history is written (F48 M17, design §4.4 and §4.5).
 */
export interface IRunHistoryScope {
  /** The store `--history` names. */
  store: IRunHistoryStore;
  /** The `--history` value, as the diagnostics' file. */
  history: string;
  /** Whole UTC days a summary keeps: `history.keepDays`, else `defaultHistoryKeepDays`. */
  keepDays: number;
  /** Failure details kept per check: `history.failureDetailKept`, else `defaultFailureDetailKept`. */
  failureDetailKept: number;
  /** The only source of today's UTC day, for the once-a-day prune. */
  clock: IClock;
  /** The run's secrets, removed from every diagnostic message. */
  redactionSet: IRedactionSet;
}
