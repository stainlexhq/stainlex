import type { IStatusClockServices } from './interfaces/i-status-clock-services.js';
import type { IStatusModuleParts } from './interfaces/i-status-module-parts.js';
import type { IStatusStore } from './interfaces/i-status-store.js';
import type { ICatchUpGate } from './ports/catch-up-gate.port.js';
import { AutomaticIncidentService } from './services/automatic-incident.service.js';
import { AutomaticNoticeService } from './services/automatic-notice.service.js';
import { DowntimeNoticeService } from './services/downtime-notice.service.js';
import { DowntimeReminderService } from './services/downtime-reminder.service.js';
import { DowntimeStepPlanService } from './services/downtime-step-plan.service.js';
import { DraftCoverService } from './services/draft-cover.service.js';
import { DraftNoticeService } from './services/draft-notice.service.js';
import { DraftRuleService } from './services/draft-rule.service.js';
import { DraftTextService } from './services/draft-text.service.js';
import { DraftWriteService } from './services/draft-write.service.js';
import { IncidentReminderService } from './services/incident-reminder.service.js';
import { NoticeAudienceService } from './services/notice-audience.service.js';
import { NoticeReleaseService } from './services/notice-release.service.js';
import { TeamReminderService } from './services/team-reminder.service.js';
import { TimeStepsService } from './services/time-steps.service.js';
import { WaitingStepsService } from './services/waiting-steps.service.js';
import { createStatusContentServices } from './status-content.module.js';

/**
 * Builds what the page does by itself, as time goes by and as the checks say (F50, design part 2 §6.4, §7 and §8.2).
 *
 * @param store - the open store.
 * @param gate - says whether the clock may change the page now. Drafts do not wait for it, because readers do not
 *   see them; what is published by itself does.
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
  const { downtimes, incidentChecks, incidents } = createStatusContentServices(store, parts);
  const covers = new DraftCoverService();
  const texts = new DraftTextService();
  const rules = new DraftRuleService(covers, texts, new AutomaticIncidentService(texts));
  const plans = new DowntimeStepPlanService();
  const reminders = new TeamReminderService(store);
  return {
    timeSteps: new TimeStepsService(reader, { downtimes, plans, reminders, gate, clock }),
    waitingSteps: new WaitingStepsService(reader, plans, gate, clock),
    downtimeNotices: new DowntimeNoticeService(reader, plans, clock),
    downtimeReminders: new DowntimeReminderService(store, gate, clock),
    incidentReminders: new IncidentReminderService(reader, clock),
    drafts: new DraftWriteService(store, { ...parts, incidents, covers, rules, gate }),
    draftNotices: new DraftNoticeService(
      reader,
      incidentChecks,
      new AutomaticNoticeService(reader, clock),
      clock,
    ),
    teamReminders: reminders,
    noticeRelease: new NoticeReleaseService(store, new NoticeAudienceService(), gate, clock),
  };
}
