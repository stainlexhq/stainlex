import type { IStatusContentServices } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { linkedPageWords } from './constants/linked-page-words.constant.js';
import type { IAdminHandlerOptions } from './interfaces/i-admin-handler-options.js';
import type {
  ILinkedPageScreenTools,
  ILinkedPageTools,
} from './interfaces/i-linked-page-screen.js';
import type { Route } from './interfaces/i-route.js';
import { LinkedPageAdditionService } from './services/linked-page-addition.service.js';
import { LinkedPageAddService } from './services/linked-page-add.service.js';
import { LinkedPageContentService } from './services/linked-page-content.service.js';
import { LinkedPageFormService } from './services/linked-page-form.service.js';
import { LinkedPageFoundContentService } from './services/linked-page-found-content.service.js';
import { LinkedPageListContentService } from './services/linked-page-list-content.service.js';
import { LinkedPageListScreenService } from './services/linked-page-list-screen.service.js';
import { LinkedPageLookUpService } from './services/linked-page-look-up.service.js';
import { LinkedPageOrderScreenService } from './services/linked-page-order-screen.service.js';
import { LinkedPageScreenService } from './services/linked-page-screen.service.js';
import { LinkedPageViewService } from './services/linked-page-view.service.js';

/** @returns the hosts of our own that no status hub can list, each with the reason (F50, hub design H4.2). */
function listOwnHosts({
  adminUrl,
  publicUrl,
  subscriberUrl,
}: IAdminHandlerOptions): ReadonlyMap<string, string> {
  const { admin, subscriberLinks, thisPage } = linkedPageWords.found.refusals;
  const reasons: ReadonlyArray<readonly [string | null | undefined, string]> = [
    [subscriberUrl, subscriberLinks],
    [adminUrl, admin],
    [publicUrl, thisPage],
  ];
  return new Map(
    reasons.flatMap(([url, reason]) =>
      typeof url === 'string' ? [[new URL(url).hostname, reason] as const] : [],
    ),
  );
}

/**
 * Builds what finds and adds the pages of the status hub, for its screens and its API (F50, hub design H7).
 *
 * @param options - the store, our own addresses, and what calls a page.
 * @param content - changes the list.
 * @param clock - the only source of now.
 * @returns both.
 */
export function createLinkedPageTools(
  options: IAdminHandlerOptions,
  { linkedPages }: Pick<IStatusContentServices, 'linkedPages'>,
  clock: IClock,
): ILinkedPageTools {
  const { guardedFetch, store } = options;
  return {
    additions: new LinkedPageAdditionService(linkedPages, store),
    lookUps: new LinkedPageLookUpService({
      ...{ guardedFetch, leases: store.leases, clock },
      ownHosts: listOwnHosts(options),
    }),
  };
}

/**
 * Builds the screens of the status hub (F50, hub design H3.4, screen 13).
 *
 * @param tools - what they work with.
 * @returns their lines for the route table.
 */
export function createLinkedPageRoutes(tools: ILinkedPageScreenTools): readonly Route[] {
  const views = new LinkedPageViewService(tools);
  const fieldForms = new LinkedPageFormService(tools);
  const list = new LinkedPageListScreenService(
    tools,
    views,
    new LinkedPageListContentService(tools),
    {
      additions: new LinkedPageAddService(tools, views, new LinkedPageFoundContentService(tools)),
      orderScreen: new LinkedPageOrderScreenService(tools, views),
    },
  );
  const content = new LinkedPageContentService(tools, fieldForms);
  const one = new LinkedPageScreenService(tools, views, { content, fieldForms });
  return [...list.buildRoutes(), ...one.buildRoutes()];
}
