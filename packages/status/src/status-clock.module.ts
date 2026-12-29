import type { IStatusClockServices } from './interfaces/i-status-clock-services.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import type { IStatusStore } from './interfaces/i-status-store.js';
import type { ICatchUpGate } from './ports/catch-up-gate.port.js';
import { DowntimeNoticeService } from './services/downtime-notice.service.js';
import { DowntimeStepPlanService } from './services/downtime-step-plan.service.js';
import { IncidentReminderService } from './services/incident-reminder.service.js';
import { TeamReminderService } from './services/team-reminder.service.js';
import { TimeStepsService } from './services/time-steps.service.js';
import { WaitingStepsService } from './services/waiting-steps.service.js';
import { createStatusContentServices } from './status-content.module.js';

/**
 * Builds what the page does by itself as time goes by (F50, design part 2 §7 and §8.2).
 *
 * @param store - the open store.
 * @param gate - says whether the clock may change the page now.
 * @param parts - the clock and the randomness.
 * @returns the services.
 */
export function createStatusClockServices(
  store: IStatusStore,
  gate: ICatchUpGate,
  parts: IStatusModuleParts,
): IStatusClockServices {
  const { clock } = parts;
  const { reader } = store;
  const { downtimes } = createStatusContentServices(store, parts);
  const plans = new DowntimeStepPlanService();
  const reminders = new TeamReminderService(store);
  return {
    timeSteps: new TimeStepsService(reader, { downtimes, plans, reminders, gate, clock }),
    waitingSteps: new WaitingStepsService(reader, plans, gate, clock),
    downtimeNotices: new DowntimeNoticeService(reader, plans, clock),
    incidentReminders: new IncidentReminderService(reader, clock),
    teamReminders: reminders,
  };
}
