import { WebhookSlackNotifier } from '@stainlex/monitor';

import type { IStatusServerModule } from './interfaces/i-status-server-module.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import type { ITeamAlertOptions } from './interfaces/i-team-alert-options.js';
import type { ITeamAlerter } from './ports/team-alerter.port.js';
import { AccessGuardService } from './services/access-guard.service.js';
import { AdminAssetService } from './services/admin-asset.service.js';
import { AdminFormService } from './services/admin-form.service.js';
import { AdminShellService } from './services/admin-shell.service.js';
import { EmailTeamAlerter } from './services/email.team-alerter.js';
import { RateLimitService } from './services/rate-limit.service.js';
import { RequestForgeryGuardService } from './services/request-forgery-guard.service.js';
import { RequestHandlerService } from './services/request-handler.service.js';
import { RouteTableService } from './services/route-table.service.js';
import { SessionService } from './services/session.service.js';
import { SlackTeamAlerter } from './services/slack.team-alerter.js';
import { StoppedPartService } from './services/stopped-part.service.js';
import { TeamAlertService } from './services/team-alert.service.js';

/** @returns the channels that are on: email only when mail can be sent at all. */
function createTeamAlerters({ config, httpRequester, mailer }: ITeamAlertOptions): ITeamAlerter[] {
  const { slackWebhook, email = [] } = config.teamAlerts ?? {};
  return [
    ...(slackWebhook === undefined
      ? []
      : [new SlackTeamAlerter(new WebhookSlackNotifier(httpRequester), slackWebhook)]),
    ...(mailer === null || email.length === 0 ? [] : [new EmailTeamAlerter(mailer, email)]),
  ];
}

/**
 * Builds the admin of the status page from its parts (F50, design part 1 §3).
 *
 * @param parts - the page's rules and the bound ports the services read.
 * @returns the module.
 * @remarks
 * Every route of the admin port joins the one table here, and nowhere else. The routes that sign in (tasks 1747 and 1756
 * to 1758) are given the one `SessionService`: its `startSession` is the only way to a session.
 */
export function createStatusServerModule(parts: IStatusServerModuleParts): IStatusServerModule {
  const { clock, secretSource } = parts;
  return {
    createAdminHandler: async (options): Promise<RequestHandlerService> => {
      const assets = await AdminAssetService.create();
      const shell = new AdminShellService(assets, new AdminFormService());
      const { database, adminUrl } = options;
      const guard = new AccessGuardService(
        new SessionService(database, secretSource, clock),
        new RequestForgeryGuardService(adminUrl),
        new RateLimitService(database, clock),
      );
      const table = new RouteTableService([...assets.buildRoutes()]);
      return new RequestHandlerService(table, guard, shell, options);
    },
    createTeamAlertService: (options) =>
      new TeamAlertService(
        createTeamAlerters(options),
        new StoppedPartService(options.store, parts.clock),
        options.config.adminUrl ?? null,
        options.reportFailure,
      ),
  };
}
