import type { IComponentScreenTools } from './interfaces/i-component-screen-tools.js';
import type { Route } from './interfaces/i-route.js';
import { TemplateContentService } from './services/template-content.service.js';
import { TemplateScreenService } from './services/template-screen.service.js';

/**
 * Builds the screen of the templates (F50, design appendix §D, screen 12).
 *
 * @param tools - what the screens that change the page work with.
 * @returns its lines for the route table.
 */
export function createTemplateRoutes(tools: IComponentScreenTools): readonly Route[] {
  return new TemplateScreenService(tools, new TemplateContentService(tools)).buildRoutes();
}
