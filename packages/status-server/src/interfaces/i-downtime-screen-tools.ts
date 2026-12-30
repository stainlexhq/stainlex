import type { DowntimeWindowService, IStatusContentServices } from '@stainlex/status';

import type { ChangeFormService } from '../services/change-form.service.js';
import type { DowntimeCheckService } from '../services/downtime-check.service.js';
import type { DowntimeContentService } from '../services/downtime-content.service.js';
import type { DowntimeFormService } from '../services/downtime-form.service.js';
import type { DowntimePageService } from '../services/downtime-page.service.js';
import type { DowntimeSetbackService } from '../services/downtime-setback.service.js';
import type { DowntimeTellService } from '../services/downtime-tell.service.js';
import type { TellChoiceService } from '../services/tell-choice.service.js';

/** What every screen of the downtime works with (F50, design appendix §D, screens 4 and 5). */
export interface IDowntimeScreenTools {
  /** Reads what the screens draw from, and answers. */
  pages: DowntimePageService;
  /** Reads and changes the downtime. */
  content: IStatusContentServices;
  /** Makes and reads what every change carries. */
  changeForms: ChangeFormService;
  /** Turns typed windows into moments and back. */
  windows: DowntimeWindowService;
  /** Checks a form. */
  checks: DowntimeCheckService;
  /** Draws the form. */
  forms: DowntimeFormService;
  /** Draws the panels of one downtime. */
  contents: DowntimeContentService;
  /** Decides whether people are told. */
  tells: TellChoiceService;
  /** Says whom the buttons tell. */
  downtimeTells: DowntimeTellService;
  /** Says why a change was not made. */
  setbacks: DowntimeSetbackService;
}
