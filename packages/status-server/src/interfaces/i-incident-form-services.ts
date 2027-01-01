import type { IncidentCorrectionService } from '../services/incident-correction.service.js';
import type { IncidentDraftService } from '../services/incident-draft.service.js';
import type { IncidentNewScreenService } from '../services/incident-new-screen.service.js';
import type { IncidentUpdateService } from '../services/incident-update.service.js';
import type { PostmortemFormService } from '../services/postmortem-form.service.js';

/** What answers the forms on the screen of one incident. */
export interface IIncidentFormServices {
  /** Posts updates. */
  updates: IncidentUpdateService;
  /** Decides about drafts. */
  drafts: IncidentDraftService;
  /** Corrects what is on the page. */
  corrections: IncidentCorrectionService;
  /** Writes the postmortem. */
  postmortems: PostmortemFormService;
  /** Takes a text whose incident is gone. */
  reports: IncidentNewScreenService;
}
