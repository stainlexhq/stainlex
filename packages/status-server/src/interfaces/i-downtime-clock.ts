import type { DowntimeDueService } from '../services/downtime-due.service.js';

/** What the downtime screens know of what happens by itself (F50, design part 2 §8.2). */
export interface IDowntimeClock {
  /** Says what a planned time that has passed means. */
  dues: DowntimeDueService;
  /** Whether the team is told of downtime on any channel. */
  hasTeamAlerts: boolean;
}
