import type { IHeartbeatResult } from './i-heartbeat-result.js';
import type { IMonitorRunReport } from './i-monitor-run-report.js';

/**
 * Receives each run of `monitor daemon` (F48, appendix D.2).
 */
export interface IMonitorRunListener {
  /**
   * Called once per run, after its state is written.
   *
   * @param report - the run's report.
   */
  onRun(report: IMonitorRunReport): void;

  /**
   * Called when a pass of the daemon failed, such as a state file that could not be written; the daemon goes on at
   * the next fire.
   *
   * @param message - what failed, with the time from `IClock`, every secret the checks use redacted.
   */
  onPassFailed(message: string): void;

  /**
   * Called when the heartbeat ping of a pass with nothing due failed (M17 design 2 §6.3); a run's failed ping is in
   * its report instead. The daemon goes on.
   *
   * @param heartbeat - the failed ping: its `{{env.NAME}}` reference and its redacted reason.
   */
  onHeartbeatFailed(heartbeat: IHeartbeatResult): void;
}
