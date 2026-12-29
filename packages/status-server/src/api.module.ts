import { type IStatusStore, LocalTimeService } from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

import type { IApiIncidentTools } from './interfaces/i-api-incident-tools.js';
import type { IComponentScreenTools } from './interfaces/i-component-screen-tools.js';
import type { IApiRoute } from './interfaces/i-route.js';
import { ApiComponentGroupService } from './services/api-component-group.service.js';
import { ApiComponentService } from './services/api-component.service.js';
import { ApiDraftService } from './services/api-draft.service.js';
import { ApiEventMapperService } from './services/api-event-mapper.service.js';
import { ApiEventReaderService } from './services/api-event-reader.service.js';
import { ApiFrameService } from './services/api-frame.service.js';
import { ApiIncidentUpdateService } from './services/api-incident-update.service.js';
import { ApiIncidentService } from './services/api-incident.service.js';
import { ApiListService } from './services/api-list.service.js';

/**
 * Builds the API (F50, design part 3 §12 and appendix §D). A new resource is one service with `listCalls`, and one line here.
 *
 * @param store - the store of the open status database.
 * @param tools - what reads and changes the page, and the clock.
 * @param publicUrl - where readers open the page; `null` when `status.yml` does not say.
 * @param random - for the ids of the changes.
 * @returns its lines for the route table.
 */
export function createApiRoutes(
  { reader }: IStatusStore,
  { content, pages, clock }: Pick<IComponentScreenTools, 'content' | 'pages' | 'clock'>,
  publicUrl: string | null,
  random: IRandom,
): readonly IApiRoute[] {
  const frame = new ApiFrameService(reader, random);
  const lists = new ApiListService();
  const mapper = new ApiEventMapperService(content, publicUrl);
  const incidentTools: IApiIncidentTools = {
    ...{ content, lists, mapper, pages, clock },
    reader: new ApiEventReaderService(content, mapper),
  };
  return [
    ...new ApiComponentService(content, lists).listCalls(),
    ...new ApiComponentGroupService(content, lists).listCalls(),
    ...new ApiIncidentService(incidentTools, new LocalTimeService(clock)).listCalls(),
    ...new ApiIncidentUpdateService(incidentTools).listCalls(),
    ...new ApiDraftService(incidentTools).listCalls(),
  ].map((line) => frame.buildRoute(line));
}
