import { type IStatusContentServices, LocalTimeService, toSignUpSettings } from '@stainlex/status';

import type { IAdminHandlerOptions } from './interfaces/i-admin-handler-options.js';
import type { IApiCallLine } from './interfaces/i-api-call.js';
import type { IApiIncidentTools } from './interfaces/i-api-incident-tools.js';
import type { IComponentScreenTools } from './interfaces/i-component-screen-tools.js';
import type { ILinkedPageTools } from './interfaces/i-linked-page-screen.js';
import type { IApiRoute } from './interfaces/i-route.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import { AddressMailLimitService } from './services/address-mail-limit.service.js';
import { ApiComponentGroupService } from './services/api-component-group.service.js';
import { ApiComponentService } from './services/api-component.service.js';
import { ApiDraftService } from './services/api-draft.service.js';
import { ApiEventMapperService } from './services/api-event-mapper.service.js';
import { ApiEventReaderService } from './services/api-event-reader.service.js';
import { ApiFrameService } from './services/api-frame.service.js';
import { ApiIncidentUpdateService } from './services/api-incident-update.service.js';
import { ApiIncidentService } from './services/api-incident.service.js';
import { ApiLinkedPageService } from './services/api-linked-page.service.js';
import { ApiListService } from './services/api-list.service.js';
import { ApiPreviewService } from './services/api-preview.service.js';
import { ApiSubscriberService } from './services/api-subscriber.service.js';
import { LinkMailService } from './services/link-mail.service.js';
import { RateLimitService } from './services/rate-limit.service.js';
import { SignUpLimitService } from './services/sign-up-limit.service.js';
import { SubscriberInviteService } from './services/subscriber-invite.service.js';
import { createSubscriberTools } from './subscriber-screens.module.js';
import { createSendSwitch } from './test-email.module.js';

/** @returns the calls for subscribers. */
function createSubscriberCalls(
  { clock, random, secretSource }: IStatusServerModuleParts,
  options: IAdminHandlerOptions,
  content: Pick<IStatusContentServices, 'components'>,
  lists: ApiListService,
): readonly IApiCallLine[] {
  const { reportFailure, store } = options;
  const tools = createSubscriberTools(store, { clock, random });
  const rateLimits = new RateLimitService(store, clock);
  const limits = new AddressMailLimitService(rateLimits);
  const invites = new SubscriberInviteService({
    ...{ store, clock, random, secretSource, sendSwitch: createSendSwitch(options) },
    linkMails: new LinkMailService({ store, clock, random, limits, reportFailure }),
    limits: new SignUpLimitService({
      ...{ clock, rateLimits, reportFailure },
      alerts: options.alerts ?? { tell: (): Promise<boolean> => Promise.resolve(false) },
      runAfterAnswer: options.mail?.runAfterAnswer ?? ((work): void => void work()),
    }),
  });
  return new ApiSubscriberService({ ...tools, content, invites, ranges: lists }).listCalls();
}

/**
 * Builds the API (F50, design part 3 §12 and appendix §D). A new resource is one service with `listCalls`, and one line here.
 *
 * @param parts - the page's rules, the clock, and the randomness for the ids of the changes.
 * @param options - the stores, and where readers open the page.
 * @param tools - what reads and changes the page.
 * @returns its lines for the route table.
 */
export function createApiRoutes(
  parts: IStatusServerModuleParts,
  options: IAdminHandlerOptions,
  {
    additions,
    content,
    lookUps,
    pages,
    tells,
  }: Pick<IComponentScreenTools, 'content' | 'pages' | 'tells'> & ILinkedPageTools,
): readonly IApiRoute[] {
  const { clock, random, statusModule } = parts;
  const { generator, publicUrl, publishTarget, store } = options;
  const previews = statusModule.createPagePreview(store);
  const frame = new ApiFrameService(store.reader, random);
  const lists = new ApiListService();
  const mapper = new ApiEventMapperService(content, publicUrl);
  const incidentTools: IApiIncidentTools = {
    ...{ content, lists, mapper, pages, clock },
    reader: new ApiEventReaderService(content, mapper, tells),
  };
  return [
    ...new ApiComponentService(content, lists).listCalls(),
    ...new ApiComponentGroupService(content, lists).listCalls(),
    ...new ApiLinkedPageService({
      ...{ linkedPages: content.linkedPages, additions, lookUps, lists, clock },
    }).listCalls(),
    ...new ApiIncidentService(incidentTools, new LocalTimeService(clock)).listCalls(),
    ...new ApiIncidentUpdateService(incidentTools).listCalls(),
    ...new ApiDraftService(incidentTools).listCalls(),
    ...createSubscriberCalls(parts, options, content, lists),
    ...new ApiPreviewService({
      ...{
        store,
        publishTarget,
        publicUrl,
        signUp: toSignUpSettings(options),
        generator,
        clock,
        statusModule,
        previews,
      },
    }).listCalls(),
  ].map((line) => frame.buildRoute(line));
}
