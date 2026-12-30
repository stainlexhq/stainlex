import type { DowntimeChangeService } from '../services/downtime-change.service.js';
import type { DowntimeNewScreenService } from '../services/downtime-new-screen.service.js';
import type { DowntimeUpdateService } from '../services/downtime-update.service.js';

/** What answers the forms on the screen of one downtime. */
export interface IDowntimeFormServices {
  /** Changes the downtime itself. */
  changes: DowntimeChangeService;
  /** Posts updates. */
  updates: DowntimeUpdateService;
  /** Takes what was written about a downtime that is gone. */
  additions: DowntimeNewScreenService;
}
