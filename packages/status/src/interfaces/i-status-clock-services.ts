import type { DowntimeNoticeService } from '../services/downtime-notice.service.js';
import type { IncidentReminderService } from '../services/incident-reminder.service.js';
import type { TeamReminderService } from '../services/team-reminder.service.js';
import type { TimeStepsService } from '../services/time-steps.service.js';
import type { WaitingStepsService } from '../services/waiting-steps.service.js';

/** What the page does by itself as time goes by (F50, design part 2 §7 and §8.2). */
export interface IStatusClockServices {
  /** Starts and ends downtime. */
  readonly timeSteps: TimeStepsService;
  /** Finds the steps that wait for the gate. */
  readonly waitingSteps: WaitingStepsService;
  /** Finds what the team should hear of downtime. */
  readonly downtimeNotices: DowntimeNoticeService;
  /** Finds the incidents that are open for long. */
  readonly incidentReminders: IncidentReminderService;
  /** Remembers what the team was told. */
  readonly teamReminders: TeamReminderService;
}
