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
   * The `seq` of the newest quorum claim the run's state has seen, per check (M17 appendix §A.4 `openClaim`, design 2
   * §7.5): the summary keeps it as `lastClaimSeq`, so the other locations learn of a claim they have not seen, and its
   * `openClaim` follows from it. A check absent here keeps the summary's; absent with no quorum.
   */
  lastClaimSeqs?: ReadonlyMap<string, number>;
}
