import type { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IRunHistoryCheckFacts } from './i-run-history-check-facts.js';
import type { IRunHistoryCheckFailure } from './i-run-history-check-failure.js';

/**
 * One check of a run record (F48 M17, appendix §A.3, design §4.4): its outcome without steps, requests or responses.
 */
export interface IRunHistoryCheck extends IRunHistoryCheckFacts {
  /** The check's name. */
  name: string;
  /** How the check ended. */
  status: MonitorCheckStatus;
  /** The attempts made. */
  attempts: number;
  /** How long the check ran, over every attempt, in milliseconds. */
  durationMs: number;
  /** Whether it passed after failing in the previous run. */
  recovered: boolean;
  /** Runs missed since the previous one. */
  missedRuns: number;
  /** Where and why it failed; `null` unless its status is `failed`. */
  failure: IRunHistoryCheckFailure | null;
}
