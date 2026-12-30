import type { IClock } from '@stainlex/writer-kit';

import type { ICatchUpGate } from '../ports/catch-up-gate.port.js';
import type { DowntimeService } from '../services/downtime.service.js';
import type { DowntimeStepPlanService } from '../services/downtime-step-plan.service.js';
import type { TeamReminderService } from '../services/team-reminder.service.js';

/** What the steps of the clock are taken with (F50, design part 2 §8.2). */
export interface ITimeStepParts {
  /** Changes the downtime. */
  downtimes: DowntimeService;
  /** Decides what is due. */
  plans: DowntimeStepPlanService;
  /** Notes that an end waits for the checks. */
  reminders: TeamReminderService;
  /** Says whether anything may happen by itself now. */
  gate: ICatchUpGate;
  /** The only source of now. */
  clock: IClock;
}
