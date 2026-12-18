import type { HeartbeatStatus } from '../enums/heartbeat-status.enum.js';

/**
 * One run's heartbeat outcome, as the run report carries it (F48 M17, appendix §A.2).
 *
 * @remarks
 * Only the shape lives here (task 1203); the heartbeat itself is task 1230.
 */
export interface IHeartbeatResult {
  /** What happened to the ping. */
  status: HeartbeatStatus;
  /** The heartbeat URL as the `{{env.NAME}}` reference it was configured with, never the URL. */
  url: string;
  /** Why the ping failed, redacted; `null` when it did not. */
  reason: string | null;
}
