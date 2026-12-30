import { WebhookSlackNotifier } from '@stainlex/monitor';
import { type IStatusStore, toSignUpSettings } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { createApiRoutes } from './api.module.js';
import { createApiScreenRoutes } from './api-screen.module.js';
import { createBackupService } from './backup.module.js';
import { createComponentRoutes } from './component-screens.module.js';
import { createDoctor, createDoctorRoutes } from './doctor.module.js';
import { createDowntimeRoutes } from './downtime-screens.module.js';
import { createEmailLinks } from './email-link.module.js';
import { createHomeRoutes } from './home-screens.module.js';
import { createIncidentRoutes } from './incident-screens.module.js';
import { linkedPageWords } from './constants/linked-page-words.constant.js';
import type { IAdminHandlerOptions } from './interfaces/i-admin-handler-options.js';
import type { IComponentScreenTools } from './interfaces/i-component-screen-tools.js';
import type { Route } from './interfaces/i-route.js';
import type { IHomeScreenParts } from './interfaces/i-home-screen-parts.js';
import type { IIncidentScreenParts } from './interfaces/i-incident-screen-parts.js';
import type { ISetUpScreenParts } from './interfaces/i-set-up-screen-parts.js';
import type { ISignInRoutesParts } from './interfaces/i-sign-in-routes-parts.js';
import type { IStatusServerModule } from './interfaces/i-status-server-module.js';
import type { IStatusServerModuleParts } from './interfaces/i-status-server-module-parts.js';
import type { ITeamAlertOptions } from './interfaces/i-team-alert-options.js';
import { createLinkedPageRoutes } from './linked-page-screens.module.js';
import { createPeopleRoutes } from './people-screens.module.js';
import type { ITeamAlerter } from './ports/team-alerter.port.js';
import { AccessGuardService } from './services/access-guard.service.js';
import { AdminAssetService } from './services/admin-asset.service.js';
import { AdminFormService } from './services/admin-form.service.js';
import { AdminHealthService } from './services/admin-health.service.js';
import { AdminPageService } from './services/admin-page.service.js';
import { AdminShellService } from './services/admin-shell.service.js';
import { ApiKeyService } from './services/api-key.service.js';
import { ChangeFormService } from './services/change-form.service.js';
import { ChangeSetbackService } from './services/change-setback.service.js';
import { ComponentViewService } from './services/component-view.service.js';
import { CustomTextDraftService } from './services/custom-text-draft.service.js';
import { DowntimeDueService } from './services/downtime-due.service.js';
import { EmailTeamAlerter } from './services/email.team-alerter.js';
import { ExportService } from './services/export.service.js';
import { FeedSourceService } from './services/feed-source.service.js';
import { LastBackupService } from './services/last-backup.service.js';
import { LinkedPageLookUpService } from './services/linked-page-look-up.service.js';
import { MemberService } from './services/member.service.js';
import { MonitorViewService } from './services/monitor-view.service.js';
import { PageBrandService } from './services/page-brand.service.js';
import { RateLimitService } from './services/rate-limit.service.js';
import { RefusalPageService } from './services/refusal-page.service.js';
import { RequestForgeryGuardService } from './services/request-forgery-guard.service.js';
import { RequestHandlerService } from './services/request-handler.service.js';
import { RestoreMarkService } from './services/restore-mark.service.js';
import { RouteTableService } from './services/route-table.service.js';
import { SessionService } from './services/session.service.js';
import { SetUpScreenService } from './services/set-up-screen.service.js';
import { SignInLinkService } from './services/sign-in-link.service.js';
import { SignInRoutesService } from './services/sign-in-routes.service.js';
import { SlackTeamAlerter } from './services/slack.team-alerter.js';
import { StoppedPartService } from './services/stopped-part.service.js';
import { TeamAlertService } from './services/team-alert.service.js';
import { TeamImageService } from './services/team-image.service.js';
import { TellChoiceService } from './services/tell-choice.service.js';
import { createSettingsRoutes } from './settings-screen.module.js';
import { createSignInScreen } from './sign-in-screen.module.js';
import { createSubscriberHandler } from './subscriber-port.module.js';
import {
  createSubscriberScreenRoutes,
  createSubscriberTools,
} from './subscriber-screens.module.js';
import { createTemplateRoutes } from './template-screens.module.js';
import { createSendSwitch, createTestEmailRoutes } from './test-email.module.js';
import { createTickLoop } from './tick.module.js';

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

/** @returns what tells the team over those channels, and remembers what it told. */
function createTeamAlertService(options: ITeamAlertOptions, clock: IClock): TeamAlertService {
  return new TeamAlertService(
    createTeamAlerters(options),
    new StoppedPartService(options.store, clock),
    options.config.adminUrl ?? null,
    options.reportFailure,
  );
}

/** @returns what the screens of the components work with. */
function createComponentTools(
  { statusModule, clock, random }: IStatusServerModuleParts,
  options: IAdminHandlerOptions,
  shell: AdminShellService,
): IComponentScreenTools {
  const { store, publicUrl, monitorHistory } = options;
  const content = statusModule.createContentServices(store);
  const pages = new AdminPageService(store.reader, shell, publicUrl);
  return {
    pages,
    views: new ComponentViewService(pages, content),
    monitorViews: new MonitorViewService(
      new FeedSourceService(store, clock),
      content.componentChecks,
      clock,
      monitorHistory !== undefined,
    ),
    content,
    forms: new AdminFormService(),
    changeForms: new ChangeFormService(random),
    setbacks: new ChangeSetbackService(store.reader),
    tells: new TellChoiceService(store.reader, createSendSwitch(options)),
    clock,
  };
}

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

/** @returns Home with the change log, and the screens that change what is on the page: its set-up, its components, its incidents, its look and settings, its mail. */
function createContentRoutes(
  parts: IStatusServerModuleParts,
  options: IAdminHandlerOptions,
  tools: IIncidentScreenParts &
    Pick<ISetUpScreenParts, 'shell'> &
    IComponentScreenTools &
    Pick<IHomeScreenParts, 'lastBackup'>,
): readonly Route[] {
  const { statusModule, clock, random, secretSource } = parts;
  const { store, publicUrl, publishTarget, reportFailure, ...host } = options;
  const sendSwitch = createSendSwitch(options);
  const { waitingSteps } = statusModule.createClockServices(store, host.catchUpGate);
  const dues = new DowntimeDueService(waitingSteps);
  const { pageSettings } = tools.content;
  const setUpScreen = new SetUpScreenService({
    ...tools,
    ...{ reader: store.reader, pageSettings, random, secretSource, publicUrl },
  });
  const images = new TeamImageService(publishTarget);
  const { offParts = [], hasTeamAlerts = false, hasBackups = false } = host;
  return [
    ...createHomeRoutes({
      ...tools,
      ...{ reader: store.reader, store, dues, offParts, hasTeamAlerts, hasBackups, sendSwitch },
      keys: new ApiKeyService(store, { clock, random, secretSource }),
      restoreMarks: new RestoreMarkService(store, clock, random),
      restoreCatchUp: host.restoreCatchUp ?? null,
    }),
    ...setUpScreen.buildRoutes(),
    ...createComponentRoutes(tools),
    ...createLinkedPageRoutes({
      ...{ ...tools, store, images, reportFailure },
      lookUps: new LinkedPageLookUpService({
        ...{ guardedFetch: host.guardedFetch, leases: store.leases, clock },
        ownHosts: listOwnHosts(options),
      }),
    }),
    ...createIncidentRoutes(tools),
    ...createTemplateRoutes(tools),
    ...createDowntimeRoutes(tools, { dues, hasTeamAlerts }),
    ...createSettingsRoutes({
      ...tools,
      settings: pageSettings,
      previews: statusModule.createPagePreview(store),
      signUp: toSignUpSettings(options),
      images,
      customTextDrafts: new CustomTextDraftService(publishTarget),
      reportFailure,
    }),
    ...createSubscriberScreenRoutes(options, sendSwitch, tools, random),
    ...createTestEmailRoutes(options, sendSwitch, tools, parts),
  ];
}

/** @returns what the commands on the host work with. None of it needs a running admin. */
function createHostServices(
  parts: IStatusServerModuleParts,
): Pick<
  IStatusServerModule,
  | 'createBackupService'
  | 'createDoctor'
  | 'createExportService'
  | 'createRestoreMarkService'
  | 'createSubscriberTools'
> {
  const { clock, random } = parts;
  return {
    createDoctor: (options) => createDoctor(options, parts),
    createExportService: ({ reader }) => new ExportService(reader),
    createSubscriberTools: (store) => createSubscriberTools(store, { clock, random }),
    createRestoreMarkService: (store) => new RestoreMarkService(store, clock, random),
    createBackupService: (options) => createBackupService(options, clock),
  };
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
  const health = new AdminHealthService(clock);
  const lastBackup = new LastBackupService();
  const createMembers = ({ reader }: IStatusStore): MemberService =>
    new MemberService(reader, random);
  const createSignInLinkService = (store: IStatusStore): SignInLinkService =>
    new SignInLinkService(store, createMembers(store), parts);
  return {
    createSignInLinkService,
    ...createHostServices(parts),
    createAdminHandler: async (options): Promise<RequestHandlerService> => {
      const assets = await AdminAssetService.create();
      const { store, adminUrl, publicUrl, publishTarget } = options;
      const forms = new AdminFormService();
      const brands = new PageBrandService(store.reader);
      const shell = new AdminShellService(assets, forms, brands);
      const members = createMembers(store);
      const sessions = new SessionService(store, secretSource, clock);
      const guard = new AccessGuardService({
        sessions,
        keys: new ApiKeyService(store, parts),
        forgeryGuard: new RequestForgeryGuardService(adminUrl),
        rateLimits: new RateLimitService(store, clock),
        members,
      });
      const signInParts: ISignInRoutesParts = {
        links: createSignInLinkService(store),
        emailLinks: createEmailLinks(options, sessions, members, parts),
        sessions,
        shell,
      };
      const signInScreen = createSignInScreen(options, signInParts, members, parts);
      const tools = createComponentTools(parts, options, shell);
      const peopleRoutes = createPeopleRoutes(
        { store, adminUrl, sessions, pages: tools.pages, members, forms, signInScreen },
        parts,
      );
      const table = new RouteTableService([
        ...assets.buildRoutes(new TeamImageService(publishTarget), brands),
        ...health.buildRoutes(),
        ...new SignInRoutesService(signInParts).buildRoutes(),
        ...signInScreen.buildRoutes(),
        ...peopleRoutes,
        ...createContentRoutes(parts, options, {
          ...{ ...tools, members, shell, lastBackup, reader: store.reader },
        }),
        ...createApiRoutes(parts, options, tools),
        ...createApiScreenRoutes(tools.pages, adminUrl),
        ...createDoctorRoutes(store, options.doctor, parts),
      ]);
      const refusals = new RefusalPageService({ shell, forms, sessions, publicUrl, brands });
      return new RequestHandlerService(table, guard, refusals, options);
    },
    createSubscriberHandler: (options) => createSubscriberHandler(options, health, parts),
    createTeamAlertService: (options) => createTeamAlertService(options, clock),
    createTickLoop: (options) => createTickLoop(options, health, lastBackup, parts),
  };
}
