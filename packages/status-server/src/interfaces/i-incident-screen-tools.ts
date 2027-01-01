import type { IStatusContentServices } from '@stainlex/status';

import type { ChangeFormService } from '../services/change-form.service.js';
import type { IncidentContentService } from '../services/incident-content.service.js';
import type { IncidentFormService } from '../services/incident-form.service.js';
import type { IncidentPageService } from '../services/incident-page.service.js';
import type { IncidentPanelService } from '../services/incident-panel.service.js';
import type { IncidentReportFormService } from '../services/incident-report-form.service.js';
import type { IncidentSetbackService } from '../services/incident-setback.service.js';
import type { IncidentTimesService } from '../services/incident-times.service.js';
import type { TellChoiceService } from '../services/tell-choice.service.js';

/** What every screen of the incidents works with (F50, design appendix §D, screens 2 and 3). */
export interface IIncidentScreenTools {
  /** Reads what the screens draw from, and answers. */
  pages: IncidentPageService;
  /** Reads and changes the incidents. */
  content: IStatusContentServices;
  /** Makes and reads what every change carries. */
  changeForms: ChangeFormService;
  /** Draws the fields of an incident. */
  fields: IncidentFormService;
  /** Draws and checks the form that puts an incident on the page. */
  reports: IncidentReportFormService;
  /** Draws what a person came to do. */
  panels: IncidentPanelService;
  /** Puts the panels together. */
  contents: IncidentContentService;
  /** Reads typed times. */
  times: IncidentTimesService;
  /** Knows who will be told, and decides whether they are. */
  tells: TellChoiceService;
  /** Says why a change was not made. */
  setbacks: IncidentSetbackService;
}
