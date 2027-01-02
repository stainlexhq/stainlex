import { SuppressionService } from '@stainlex/status';

import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import type { ISubscriberHandlerOptions } from './interfaces/i-subscriber-handler-options.js';
import { AddressMailLimitService } from './services/address-mail-limit.service.js';
import type { AdminHealthService } from './services/admin-health.service.js';
import { AskForLinkService } from './services/ask-for-link.service.js';
import { ConfirmPageService } from './services/confirm-page.service.js';
import { LeaveRecordService } from './services/leave-record.service.js';
import { LeaveService } from './services/leave.service.js';
import { LinkMailService } from './services/link-mail.service.js';
import { ManagePageService } from './services/manage-page.service.js';
import { PageBrandService } from './services/page-brand.service.js';
import { RateLimitService } from './services/rate-limit.service.js';
import { RequestForgeryGuardService } from './services/request-forgery-guard.service.js';
import { RequestHandlerService } from './services/request-handler.service.js';
import { RouteTableService } from './services/route-table.service.js';
import { SendSwitchService } from './services/send-switch.service.js';
import { toSignUpDayRate } from './services/sign-up-day-rate.function.js';
import { SignUpLimitService } from './services/sign-up-limit.service.js';
import { SignUpService } from './services/sign-up.service.js';
import { SubscriberAssetService } from './services/subscriber-asset.service.js';
import { SubscriberChoiceService } from './services/subscriber-choice.service.js';
import { SubscriberGuardService } from './services/subscriber-guard.service.js';
import { SubscriberPageService } from './services/subscriber-page.service.js';
import { SubscriberRecordService } from './services/subscriber-record.service.js';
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
  const { email, publicUrl, reportFailure, runAfterAnswer, store, subscriberUrl } = options;
  const assets = await SubscriberAssetService.create();
  const pages = new SubscriberPageService(assets, new PageBrandService(store.reader), publicUrl);
  const choices = new SubscriberChoiceService(store.reader);
  const rateLimits = new RateLimitService(store, clock);
  const limits = new SignUpLimitService({
    ...{ alerts: options.alerts, clock, rateLimits, reportFailure, runAfterAnswer },
  });
  const linkMails = new LinkMailService({
    ...{ store, clock, random, reportFailure },
    limits: new AddressMailLimitService(rateLimits),
  });
  const sendSwitch = email === null ? null : new SendSwitchService(store.reader, email);
  const linkQuestions = new AskForLinkService(pages, sendSwitch);
  const leaveRecords = new LeaveRecordService(store, options.backupFiles, clock);
  const routes = new SubscriberRoutesService({
    ...{ sendSwitch, limits, linkMails, linkQuestions, pages, publicUrl, runAfterAnswer },
    signUpDayRate: toSignUpDayRate(email ?? {}),
    signUps: new SignUpService({
      ...{ store, clock, random, secretSource, publicUrl, reportFailure },
      ...{ choices, linkMails },
    }),
    confirmPages: new ConfirmPageService(
      new SubscriptionService(store, clock, publicUrl, choices),
      pages,
    ),
    leaving: new LeaveService(
      new SuppressionService(store, clock),
      pages,
      linkQuestions,
      // What fails now is tried again by the tick, which then reports it.
      () => runAfterAnswer(() => leaveRecords.recordWaiting().catch(() => undefined)),
    ),
    managePages: new ManagePageService(
      new SubscriberRecordService(store, clock, publicUrl, choices),
      choices,
      pages,
      linkQuestions,
    ),
  });
  const table = new RouteTableService([
    ...assets.buildRoutes(new TeamImageService(options.publishTarget)),
    ...health.buildRoutes(),
    ...routes.buildRoutes(),
  ]);
  const guard = new SubscriberGuardService(
    new RequestForgeryGuardService(subscriberUrl),
    rateLimits,
  );
  return new RequestHandlerService(table, guard, pages, options);
}
