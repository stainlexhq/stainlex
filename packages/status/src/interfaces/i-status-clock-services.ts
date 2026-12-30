import type { DowntimeNoticeService } from '../services/downtime-notice.service.js';
import type { DowntimeReminderService } from '../services/downtime-reminder.service.js';
import type { DraftNoticeService } from '../services/draft-notice.service.js';
import type { DraftWriteService } from '../services/draft-write.service.js';
import type { IncidentReminderService } from '../services/incident-reminder.service.js';
import type { NoticeReleaseService } from '../services/notice-release.service.js';
import type { TeamReminderService } from '../services/team-reminder.service.js';
import type { TimeStepsService } from '../services/time-steps.service.js';
import type { WaitingStepsService } from '../services/waiting-steps.service.js';

/** What the page does by itself, as time goes by and as the checks say (F50, design part 2 §6.4, §7 and §8.2). */
export interface IStatusClockServices {
  /** Starts and ends downtime. */
  readonly timeSteps: TimeStepsService;
  /** Finds the steps that wait for the gate. */
  readonly waitingSteps: WaitingStepsService;
  /** Finds what the team should hear of downtime. */
  readonly downtimeNotices: DowntimeNoticeService;
  /** Reminds subscribers of downtime before it starts. */
  readonly downtimeReminders: DowntimeReminderService;
  /** Finds the incidents that are open for long. */
  readonly incidentReminders: IncidentReminderService;
  /** Prepares and withdraws the monitor's drafts. */
  readonly drafts: DraftWriteService;
  /** Finds what the team should hear of drafts, and of what has recovered. */
  readonly draftNotices: DraftNoticeService;
  /** Remembers what the team was told. */
  readonly teamReminders: TeamReminderService;
  /** Lets what subscribers are to be told go to them. */
  readonly noticeRelease: NoticeReleaseService;
}
