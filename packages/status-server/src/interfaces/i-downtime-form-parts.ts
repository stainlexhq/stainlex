import type { IStatusContentServices } from '@stainlex/status';

import type { AdminFormService } from '../services/admin-form.service.js';
import type { ChangeFormService } from '../services/change-form.service.js';
import type { DowntimePreviewService } from '../services/downtime-preview.service.js';
import type { DowntimeTellService } from '../services/downtime-tell.service.js';
import type { DowntimeWhenService } from '../services/downtime-when.service.js';
import type { IncidentFormService } from '../services/incident-form.service.js';

/** What the form of a downtime is drawn with. */
export interface IDowntimeFormParts {
  /** Draws the fields every form of the admin has. */
  forms: AdminFormService;
  /** Makes what every change carries. */
  changeForms: ChangeFormService;
  /** Draws the errors. */
  fields: IncidentFormService;
  /** Draws the fields of the window. */
  whens: DowntimeWhenService;
  /** Draws what stands beside the form. */
  previews: DowntimePreviewService;
  /** Says who will be told, and when. */
  tells: DowntimeTellService;
  /** Reads what is planned, for the script to find overlaps. */
  content: IStatusContentServices;
}
