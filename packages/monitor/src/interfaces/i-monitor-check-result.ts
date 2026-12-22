import type { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IMonitorStepResult } from './i-monitor-step-result.js';

/**
 * How one check ended in a run (F48, appendix C.2, amended by appendix 2 §K.1 and §K.4).
 */
export interface IMonitorCheckResult {
  /** The check's name. */
  name: string;
  /** The check file's path. */
  file: string;
  /** How the check ended. */
  status: MonitorCheckStatus;
  /** The attempts made: the `<a>` of appendix B.2's `(attempt <a> of <A>)`; `0` for a skipped check. */
  attempts: number;
  /** The attempts allowed, `retries + 1`: the `<A>` of appendix B.2 (pre-flight C13). */
  maxAttempts: number;
  /** How long the check ran, over every attempt, in milliseconds. */
  durationMs: number;
  /** The steps of the last attempt, in order. */
  steps: IMonitorStepResult[];
  /** Whether it passed after failing in the previous run; set only from the run's transitions (appendix 2 §K.4). */
  recovered: boolean;
  /** Runs missed since the previous one (design §8.2); set only from the run's transitions. */
  missedRuns: number;
  /** Runs the daemon skipped because the previous one was still running. */
  overlapSkipped: number;
  /** The check file's `description`; absent when the file has none, and from a report written before R35. */
  description?: string;
  /** The check's schedule as written, `every 5m` or `cron <expression>`; absent when it has none. */
  schedule?: string;
  /** The `alerts:` channel names the check file lists; absent when it lists none (the default channels apply). */
  alerts?: string[];
}
