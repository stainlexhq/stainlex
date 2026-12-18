import type { IMonitorCheckResult } from './i-monitor-check-result.js';

/**
 * A failed check's full result, kept apart from the run record (F48 M17, appendix §A.3, G-4 (c)): written create-only
 * at `history/failures/<location>/<check>/<startedAt>-<runId>.json`, the newest `failureDetailKept` per check and
 * location.
 */
export interface IRunFailureDetail {
  /** The run's sortable id. */
  runId: string;
  /** Where the run ran. */
  location: string;
  /** When the run started, ISO 8601 UTC. */
  startedAt: string;
  /** The check's redacted result, as `--format json` prints it: steps, assertions and response excerpts. */
  check: IMonitorCheckResult;
}
