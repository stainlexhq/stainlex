import type { ILinkedPageScreenTools } from './interfaces/i-linked-page-screen.js';
import type { Route } from './interfaces/i-route.js';
import { LinkedPageAddService } from './services/linked-page-add.service.js';
import { LinkedPageFoundContentService } from './services/linked-page-found-content.service.js';
import { LinkedPageListContentService } from './services/linked-page-list-content.service.js';
import { LinkedPageListScreenService } from './services/linked-page-list-screen.service.js';
import { LinkedPageOrderScreenService } from './services/linked-page-order-screen.service.js';
import { LinkedPageViewService } from './services/linked-page-view.service.js';

/**
 * Builds the screens of the status hub (F50, hub design H3.4, screen 13).
 *
 * @param tools - what they work with.
 * @returns their lines for the route table.
 */
export function createLinkedPageRoutes(tools: ILinkedPageScreenTools): readonly Route[] {
  const views = new LinkedPageViewService(tools);
  return new LinkedPageListScreenService(tools, views, new LinkedPageListContentService(tools), {
    additions: new LinkedPageAddService(tools, views, new LinkedPageFoundContentService(tools)),
    orderScreen: new LinkedPageOrderScreenService(tools, views),
  }).buildRoutes();
}
