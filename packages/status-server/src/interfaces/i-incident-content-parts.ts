import type { IStatusContentServices } from '@stainlex/status';

import type { DeliveryCountService } from '../services/delivery-count.service.js';
import type { IncidentDeletionService } from '../services/incident-deletion.service.js';
import type { IncidentLogService } from '../services/incident-log.service.js';
import type { IncidentPanelService } from '../services/incident-panel.service.js';
import type { IncidentRecoveryService } from '../services/incident-recovery.service.js';
import type { IncidentReportFormService } from '../services/incident-report-form.service.js';
import type { MailTroubleNoteService } from '../services/mail-trouble-note.service.js';
import type { TellChoiceService } from '../services/tell-choice.service.js';

/** What the screen of an incident is put together from (F50, design appendix §D, screen 3). */
export interface IIncidentContentParts {
  /** Draws what the person came to do. */
  panels: IncidentPanelService;
  /** Draws the form of a draft. */
  reports: IncidentReportFormService;
  /** Tells what the team did. */
  log: IncidentLogService;
  /** Reads what the team wrote about it afterwards. */
  postmortems: Pick<IStatusContentServices['postmortems'], 'read'>;
  /** Draws the question before an incident is deleted. */
  deletions: IncidentDeletionService;
  /** Reads what the checks say of an incident. */
  checks: IStatusContentServices['incidentChecks'];
  /** Knows whether people can be told at all. */
  tells: Pick<TellChoiceService, 'findOffer'>;
  /** Tells what became of telling them. */
  deliveryCounts: DeliveryCountService;
  /** Says that people do not get their emails. */
  mailTroubles: MailTroubleNoteService;
  /** Offers to resolve an incident that is over. */
  recoveries: IncidentRecoveryService;
}
