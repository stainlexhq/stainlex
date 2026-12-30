import type { IDeliveryResult } from './i-delivery-result.js';
import type { IHeartbeatResult } from './i-heartbeat-result.js';
import type { IRunHistoryCheck } from './i-run-history-check.js';

/**
 * One run, as its history keeps it (F48 M17, appendix §A.3, design §4.4, G-3 (a)): one per run, created
 * create-only and replaced only by its own run while that lasts, at `history/runs/<location>/<yyyy-mm-dd>/<startedAt>-<runId>.json` (appendix §C.1).
 *
 * @remarks
 * Compact by design (G-4 (c)): no step, request or response excerpt. A failed check's full result is kept apart as an
 * `IRunFailureDetail`. Every string comes from the redacted run report.
 */
export interface IRunHistoryRecord {
  /** The format's version; `1` is the only one. */
  schemaVersion: 1;
  /** The run's sortable id. */
  runId: string;
  /** Where the run ran. */
  location: string;
  /** The run's label. */
  label: string;
  /** When the run started, ISO 8601 UTC from `IClock`. */
  startedAt: string;
  /** When the run finished, ISO 8601 UTC from `IClock`. */
  finishedAt: string;
  /** Whether the run failed. */
  isFailing: boolean;
  /** One result per alert message of the run. */
  deliveries: IDeliveryResult[];
  /** The run's heartbeat outcome; `null` when none was attempted. */
  heartbeat: IHeartbeatResult | null;
  /** The codes of the run's `Monitor/*` diagnostics, unique and sorted. */
  diagnosticCodes: string[];
  /** One entry per check of the run, sorted by name. */
  checks: IRunHistoryCheck[];
  /**
   * `false` in a record written while the run's checks still went (F50, appendix 2 §G): `checks` holds those that had
   * finished, and the run is going or died. Absent once the run has ended.
   */
  isRunFinished?: false;
}
