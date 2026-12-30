import type { IStatusStore, LogLine } from '@stainlex/status';

import type { AdminHealthService } from '../services/admin-health.service.js';
import type { HeartbeatService } from '../services/heartbeat.service.js';
import type { TeamAlertService } from '../services/team-alert.service.js';

/** What the tick works with, beside its parts. */
export interface ITickServices extends Pick<IStatusStore, 'leases'> {
  /** Tells the team of a part that stops or is back. */
  alerts: TeamAlertService;
  /** Remembers when a tick finished. */
  health: AdminHealthService;
  /** Pings the address of `heartbeatUrl`; `null` without one. */
  heartbeat: HeartbeatService | null;
  /** Told, in one line, of a part that failed. */
  reportFailure: (line: LogLine) => void;
}
