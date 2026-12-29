import { WebhookSlackNotifier } from '@stainlex/monitor';
import type { IStatusStore } from '@stainlex/status';

import { createComponentRoutes } from './component-screens.module.js';
import type { IAdminHandlerOptions } from './interfaces/i-admin-handler-options.js';
import type { Route } from './interfaces/i-route.js';
import type { IStatusServerModule } from './interfaces/i-status-server-module.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import type { ITeamAlertOptions } from './interfaces/i-team-alert-options.js';
import type { ITeamAlerter } from './ports/team-alerter.port.js';
import { AccessGuardService } from './services/access-guard.service.js';
import { AdminAssetService } from './services/admin-asset.service.js';
import { AdminFormService } from './services/admin-form.service.js';
import { AdminPageService } from './services/admin-page.service.js';
import { AdminShellService } from './services/admin-shell.service.js';
import { ChangeFormService } from './services/change-form.service.js';
import { ChangeSetbackService } from './services/change-setback.service.js';
import { ComponentViewService } from './services/component-view.service.js';
import { EmailTeamAlerter } from './services/email.team-alerter.js';
import { MemberMatchService } from './services/member-match.service.js';
import { MemberService } from './services/member.service.js';
import { PageBrandService } from './services/page-brand.service.js';
import { ProviderSignInService } from './services/provider-sign-in.service.js';
import { RateLimitService } from './services/rate-limit.service.js';
import { RequestForgeryGuardService } from './services/request-forgery-guard.service.js';
import { RequestHandlerService } from './services/request-handler.service.js';
import { RouteTableService } from './services/route-table.service.js';
import { SessionService } from './services/session.service.js';
import { SignInAttemptService } from './services/sign-in-attempt.service.js';
import { SignInLinkService } from './services/sign-in-link.service.js';
import { SignInRoutesService } from './services/sign-in-routes.service.js';
import { SignInScreenService } from './services/sign-in-screen.service.js';
import { SlackTeamAlerter } from './services/slack.team-alerter.js';
import { StoppedPartService } from './services/stopped-part.service.js';
import { TeamAlertService } from './services/team-alert.service.js';
import { TeamImageService } from './services/team-image.service.js';
import { createSettingsRoutes } from './settings-screen.module.js';
import { createSignInProviders } from './sign-in-providers.module.js';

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

/** @returns the screens of somebody who is signed in. */
function createScreenRoutes(
  { statusModule, clock, random }: IStatusServerModuleParts,
  { store, publicUrl, publishTarget, reportFailure }: IAdminHandlerOptions,
  shell: AdminShellService,
): readonly Route[] {
  const content = statusModule.createContentServices(store);
  const pages = new AdminPageService(store.reader, shell, publicUrl);
  const formTools = {
    pages,
    forms: new AdminFormService(),
    changeForms: new ChangeFormService(random),
    setbacks: new ChangeSetbackService(store.reader),
  };
  return [
    ...createComponentRoutes({
      ...formTools,
      views: new ComponentViewService(pages, content),
      content,
      clock,
    }),
    ...createSettingsRoutes({
      ...formTools,
      settings: content.pageSettings,
      previews: statusModule.createPagePreview(store),
      images: new TeamImageService(publishTarget),
      reportFailure,
    }),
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
  const { clock, random, secretSource } = parts;
  const createMembers = ({ reader }: IStatusStore): MemberService =>
    new MemberService(reader, random);
  const createSignInLinkService = (store: IStatusStore): SignInLinkService =>
    new SignInLinkService(store, createMembers(store), parts);
  const createSignInScreen = (
    {
      store,
      adminUrl,
      reportFailure,
      signIn = {},
      fetchFromProvider = fetch,
    }: IAdminHandlerOptions,
    sessions: SessionService,
    shell: AdminShellService,
  ): SignInScreenService =>
    new SignInScreenService({
      providers: createSignInProviders(signIn, fetchFromProvider, reportFailure),
      signIns: new ProviderSignInService(
        new SignInAttemptService(store, secretSource, clock, adminUrl),
        new MemberMatchService(store, createMembers(store), clock, random),
        sessions,
      ),
      shell,
      reportFailure,
    });
  return {
    createSignInLinkService,
    createAdminHandler: async (options): Promise<RequestHandlerService> => {
      const assets = await AdminAssetService.create();
      const { store, adminUrl, publishTarget } = options;
      const brands = new PageBrandService(store.reader);
      const shell = new AdminShellService(assets, new AdminFormService(), brands);
      const sessions = new SessionService(store, secretSource, clock);
      const guard = new AccessGuardService(
        sessions,
        new RequestForgeryGuardService(adminUrl),
        new RateLimitService(store, clock),
        createMembers(store),
      );
      const signInRoutes = new SignInRoutesService(createSignInLinkService(store), sessions, shell);
      const signInScreen = createSignInScreen(options, sessions, shell);
      const table = new RouteTableService([
        ...assets.buildRoutes(new TeamImageService(publishTarget), brands),
        ...signInRoutes.buildRoutes(),
        ...signInScreen.buildRoutes(),
        ...createScreenRoutes(parts, options, shell),
      ]);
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
