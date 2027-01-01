import type { IStatusContentServices } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { AdminFormService } from '../services/admin-form.service.js';
import type { AdminPageService } from '../services/admin-page.service.js';
import type { ChangeFormService } from '../services/change-form.service.js';
import type { ChangeSetbackService } from '../services/change-setback.service.js';
import type { ComponentViewService } from '../services/component-view.service.js';
import type { MonitorViewService } from '../services/monitor-view.service.js';
import type { TellChoiceService } from '../services/tell-choice.service.js';

/** What every screen of the components works with (F50, design appendix §D, screen 6). */
export interface IComponentScreenTools {
  /** Reads the status page, and answers. */
  pages: AdminPageService;
  /** Reads the components. */
  views: ComponentViewService;
  /** Reads the monitor's checks. */
  monitorViews: MonitorViewService;
  /** Changes them. */
  content: IStatusContentServices;
  /** Draws forms and their fields. */
  forms: AdminFormService;
  /** Makes and reads what every change carries. */
  changeForms: ChangeFormService;
  /** Says why a change was not saved. */
  setbacks: ChangeSetbackService;
  /** Knows how many people follow a component. */
  tells: TellChoiceService;
  /** The only source of now. */
  clock: IClock;
}
