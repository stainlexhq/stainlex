import type { IDeliveryResult } from './i-delivery-result.js';
import type { IHeartbeatResult } from './i-heartbeat-result.js';
import type { IMonitorRunReport } from './i-monitor-run-report.js';

/**
 * What a run's history is built from (F48 M17, design §4.4): the redacted run report and the run's identity.
 *
 * @remarks
 * `runId`, `location`, `deliveries` and `heartbeat` are passed beside the report until the report carries them
 * (tasks 1203 and 1204); the persistence hook then reads them from it.
 */
export interface IRunHistorySource {
  /** The run's report, every string redacted. */
  report: IMonitorRunReport;
  /** The run's sortable id. */
  runId: string;
  /** Where the run ran. */
  location: string;
  /** One result per alert message of the run. */
  deliveries: readonly IDeliveryResult[];
  /** The run's heartbeat outcome; `null` when none was attempted. */
  heartbeat: IHeartbeatResult | null;
  /**
   * Each check's open quorum claim as the run's state sees it (M17 appendix §A.4 `openClaim`): the claim's `seq`, or
   * `null` when its last claim is a resolve. A check absent here keeps the summary's `openClaim`; absent with no quorum.
   */
  openClaims?: ReadonlyMap<string, number | null>;
}
