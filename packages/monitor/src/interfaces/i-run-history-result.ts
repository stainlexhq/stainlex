import type { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';

/**
 * One of a check's newest results in its location's summary (F48 M17, appendix §A.4 `recent`).
 */
export interface IRunHistoryResult {
  /** When the run started, ISO 8601 UTC. */
  startedAt: string;
  /** How the check ended. */
  status: MonitorCheckStatus;
  /** How long the check ran, over every attempt, in milliseconds. */
  durationMs: number;
}
