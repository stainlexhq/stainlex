import type { Route } from './interfaces/i-route.js';
import type { IComponentScreenTools } from './interfaces/i-component-screen-tools.js';
import { ComponentAutomaticFormService } from './services/component-automatic-form.service.js';
import { ComponentCheckFormService } from './services/component-check-form.service.js';
import { ComponentContentService } from './services/component-content.service.js';
import { ComponentDetailsFormService } from './services/component-details-form.service.js';
import { ComponentGroupContentService } from './services/component-group-content.service.js';
import { ComponentGroupScreenService } from './services/component-group-screen.service.js';
import { ComponentListContentService } from './services/component-list-content.service.js';
import { ComponentListScreenService } from './services/component-list-screen.service.js';
import { ComponentOrderScreenService } from './services/component-order-screen.service.js';
import { ComponentScreenService } from './services/component-screen.service.js';
import { ComponentStatusFormService } from './services/component-status-form.service.js';

/**
 * Builds the screens of the components (F50, design appendix §D, screen 6).
 *
 * @param tools - what they work with.
 * @returns their lines for the route table.
 */
export function createComponentRoutes(tools: IComponentScreenTools): readonly Route[] {
  const statusForms = new ComponentStatusFormService(tools);
  const detailsForms = new ComponentDetailsFormService(tools);
  const listContent = new ComponentListContentService(tools, statusForms, detailsForms);
  const checkForms = new ComponentCheckFormService(tools);
  const automaticForms = new ComponentAutomaticFormService(tools);
  const componentForms = { statusForms, detailsForms, checkForms, automaticForms };
  const content = new ComponentContentService(tools, componentForms);
  const groupContent = new ComponentGroupContentService(tools, detailsForms);
  return [
    ...new ComponentListScreenService(
      tools,
      listContent,
      statusForms,
      new ComponentOrderScreenService(tools),
    ).buildRoutes(),
    ...new ComponentScreenService(tools, content, componentForms).buildRoutes(),
    ...new ComponentGroupScreenService(tools, groupContent).buildRoutes(),
  ];
}
