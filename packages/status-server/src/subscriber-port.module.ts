import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import type { ISubscriberHandlerOptions } from './interfaces/i-subscriber-handler-options.js';
import type { AdminHealthService } from './services/admin-health.service.js';
import { ConfirmPageService } from './services/confirm-page.service.js';
import { PageBrandService } from './services/page-brand.service.js';
import { RateLimitService } from './services/rate-limit.service.js';
import { RequestForgeryGuardService } from './services/request-forgery-guard.service.js';
import { RequestHandlerService } from './services/request-handler.service.js';
import { RouteTableService } from './services/route-table.service.js';
import { SignUpService } from './services/sign-up.service.js';
import { SubscriberAssetService } from './services/subscriber-asset.service.js';
import { SubscriberGuardService } from './services/subscriber-guard.service.js';
import { SubscriberPageService } from './services/subscriber-page.service.js';
import { SubscriberRoutesService } from './services/subscriber-routes.service.js';
import { SubscriptionService } from './services/subscription.service.js';
import { TeamImageService } from './services/team-image.service.js';

/**
 * Builds the handler of the subscriber port (F50, design part 1 §1): the one listener that must be public, with every route it
 * has. None of the admin's joins it.
 *
 * @param options - what the host sets.
 * @param health - answers for `GET /healthz`.
 * @param parts - the clock and the randomness.
 * @returns the handler.
 */
export async function createSubscriberHandler(
  options: ISubscriberHandlerOptions,
  health: AdminHealthService,
  { clock, random, secretSource }: IStatusServerModuleParts,
): Promise<RequestHandlerService> {
  const { publicUrl, publishTarget, reportFailure, runAfterAnswer, store, subscriberUrl } = options;
  const assets = await SubscriberAssetService.create();
  const pages = new SubscriberPageService(assets, new PageBrandService(store.reader), publicUrl);
  const routes = new SubscriberRoutesService({
    ...{ pages, publicUrl, runAfterAnswer },
    signUps: new SignUpService({ store, clock, random, secretSource, publicUrl, reportFailure }),
    confirmPages: new ConfirmPageService(new SubscriptionService(store, clock, publicUrl), pages),
  });
  const table = new RouteTableService([
    ...assets.buildRoutes(new TeamImageService(publishTarget)),
    ...health.buildRoutes(),
    ...routes.buildRoutes(),
  ]);
  const guard = new SubscriberGuardService(
    publicUrl,
    new RequestForgeryGuardService(subscriberUrl),
    new RateLimitService(store, clock),
  );
  return new RequestHandlerService(table, guard, pages, options);
}
