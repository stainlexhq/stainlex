import type { IStatusContentServices, IStatusStore } from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

import type { IApiRoute } from './interfaces/i-route.js';
import { ApiComponentGroupService } from './services/api-component-group.service.js';
import { ApiComponentService } from './services/api-component.service.js';
import { ApiFrameService } from './services/api-frame.service.js';
import { ApiListService } from './services/api-list.service.js';

/**
 * Builds the API (F50, design part 3 §12 and appendix §D). A new resource is one service with `listCalls`, and one line here.
 *
 * @param store - the store of the open status database.
 * @param content - reads and changes the page.
 * @param random - for the ids of the changes.
 * @returns its lines for the route table.
 */
export function createApiRoutes(
  { reader }: IStatusStore,
  content: IStatusContentServices,
  random: IRandom,
): readonly IApiRoute[] {
  const frame = new ApiFrameService(reader, random);
  const lists = new ApiListService();
  return [
    ...new ApiComponentService(content, lists).listCalls(),
    ...new ApiComponentGroupService(content, lists).listCalls(),
  ].map((line) => frame.buildRoute(line));
}
