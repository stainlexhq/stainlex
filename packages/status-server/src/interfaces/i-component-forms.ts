import type { ComponentAutomaticFormService } from '../services/component-automatic-form.service.js';
import type { ComponentCheckFormService } from '../services/component-check-form.service.js';
import type { ComponentDetailsFormService } from '../services/component-details-form.service.js';
import type { ComponentStatusFormService } from '../services/component-status-form.service.js';

/** The forms on a component's own screen (F50, design appendix §D, screen 6). */
export interface IComponentForms {
  /** Sets the status. */
  statusForms: ComponentStatusFormService;
  /** Reads the details. */
  detailsForms: ComponentDetailsFormService;
  /** Sets the checks that watch it. */
  checkForms: ComponentCheckFormService;
  /** Switches it to automatic. */
  automaticForms: ComponentAutomaticFormService;
}
