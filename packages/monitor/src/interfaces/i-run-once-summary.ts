import type { HeartbeatStatus } from '../enums/heartbeat-status.enum.js';

/**
 * What a runner entry returns for one scheduled run (F48, M16 appendix §A.4): the totals of its report.
 */
export interface IRunOnceSummary {
  /** How many checks ran, skipped ones included. */
  checks: number;
  /**
   * How many of them ended `failed`. Skipped checks are not counted, so `0` does not mean the run passed: read
   * `IMonitorRunReport.isFailing` for that.
   */
  failed: number;
  /** How many Slack messages were delivered. */
  messagesSent: number;
  /** How many alert messages, of any channel kind, were not delivered after the channel's retries. */
  deliveriesFailed: number;
  /** Whether the run did nothing because another run held the lease. */
  isLeaseHeld: boolean;
  /** What happened to the run's heartbeat ping (M17 design 2 §6.3); absent when `config.yml` sets no heartbeat. */
  heartbeat?: HeartbeatStatus;
}
