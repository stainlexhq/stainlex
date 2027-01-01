import { LocalTimeService, TypedWindowService, WindowReadBackService } from '@stainlex/status';

import { IncidentTimeReader } from './browser/incident-time-reader.js';
import type { IIncidentScreenParts } from './interfaces/i-incident-screen-parts.js';
import type { IIncidentScreenTools } from './interfaces/i-incident-screen-tools.js';
import type { Route } from './interfaces/i-route.js';
import { DeliveryCountService } from './services/delivery-count.service.js';
import { IncidentContentService } from './services/incident-content.service.js';
import { IncidentCorrectionService } from './services/incident-correction.service.js';
import { IncidentCorrectionFormService } from './services/incident-correction-form.service.js';
import { IncidentDeletionService } from './services/incident-deletion.service.js';
import { IncidentDraftService } from './services/incident-draft.service.js';
import { IncidentFormService } from './services/incident-form.service.js';
import { IncidentListScreenService } from './services/incident-list-screen.service.js';
import { IncidentLogService } from './services/incident-log.service.js';
import { IncidentNewScreenService } from './services/incident-new-screen.service.js';
import { IncidentPageService } from './services/incident-page.service.js';
import { IncidentPanelService } from './services/incident-panel.service.js';
import { IncidentRecoveryService } from './services/incident-recovery.service.js';
import { IncidentReportFormService } from './services/incident-report-form.service.js';
import { IncidentScreenService } from './services/incident-screen.service.js';
import { IncidentSetbackService } from './services/incident-setback.service.js';
import { IncidentTimesService } from './services/incident-times.service.js';
import { PostmortemFormService } from './services/postmortem-form.service.js';
import { IncidentUpdateService } from './services/incident-update.service.js';
import { MailTroubleNoteService } from './services/mail-trouble-note.service.js';

/** @returns what every screen of the incidents works with. */
function createTools(parts: IIncidentScreenParts): IIncidentScreenTools {
  const { pages, content, forms, changeForms, setbacks, members, clock, reader, tells } = parts;
  const fields = new IncidentFormService(forms, changeForms);
  const windows = new TypedWindowService(clock, new LocalTimeService(clock));
  const times = new IncidentTimesService(
    new IncidentTimeReader(windows, new WindowReadBackService()),
  );
  const reports = new IncidentReportFormService(fields, times, tells);
  const panels = new IncidentPanelService(fields, tells);
  const log = new IncidentLogService(content, members);
  const deletions = new IncidentDeletionService(forms, changeForms);
  return {
    ...{ content, changeForms, fields, times, reports, panels, tells },
    pages: new IncidentPageService(pages, content, clock),
    contents: new IncidentContentService({
      ...{ panels, reports, log, deletions, checks: content.incidentChecks },
      ...{ postmortems: content.postmortems },
      tells,
      mailTroubles: new MailTroubleNoteService(reader),
      deliveryCounts: new DeliveryCountService(reader),
      recoveries: new IncidentRecoveryService(fields, tells),
    }),
    setbacks: new IncidentSetbackService(members, setbacks),
  };
}

/**
 * Builds the screens of the incidents (F50, design appendix §D, screens 2 and 3).
 *
 * @param parts - what every screen of the admin is built from.
 * @returns their lines for the route table.
 */
export function createIncidentRoutes(parts: IIncidentScreenParts): readonly Route[] {
  const tools = createTools(parts);
  const reports = new IncidentNewScreenService(tools);
  const updates = new IncidentUpdateService(tools);
  const drafts = new IncidentDraftService(tools, updates);
  const corrections = new IncidentCorrectionService(
    tools,
    new IncidentCorrectionFormService(
      tools.fields,
      tools.tells,
      new DeliveryCountService(parts.reader),
    ),
  );
  return [
    ...new IncidentListScreenService(tools).buildRoutes(),
    ...reports.buildRoutes(),
    ...new IncidentScreenService(tools, {
      ...{ updates, drafts, corrections, reports },
      postmortems: new PostmortemFormService(tools),
    }).buildRoutes(),
  ];
}
