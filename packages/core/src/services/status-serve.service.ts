import {
  CatchUpGateService,
  type ICatchUpGate,
  type IPublishTarget,
  type IStatusMailer,
  type IStatusStore,
  logLine,
  type RestoreCatchUpService,
  RestoredGateService,
  SchemaStepService,
  StatusConfigPart,
} from '@stainlex/status';
import {
  AfterAnswerService,
  type IRunningHttpServer,
  NodeHttpServerService,
} from '@stainlex/status-runners';
import {
  type IBackupOptions,
  type IFeedStore,
  type RequestHandlerService,
  type TeamAlertService,
  type TickLoopService,
  UpgradeService,
} from '@stainlex/status-server';

import type { IStatusServeParts } from '../interfaces/i-status-serve-parts.js';
import type { IStatusServeRequest } from '../interfaces/i-status-serve-request.js';

/** Every address of the machine: in a container the proxy comes from outside. */
const everyAddress = '0.0.0.0';

/** The open stores of a server. */
interface IServedStores extends Pick<IBackupOptions, 'useCopy'> {
  /** The status database. */
  store: IStatusStore;
  /** The public store. */
  target: IPublishTarget;
}

/** What the listeners and the work of the server share. */
interface ISharedServerParts extends Omit<IServedStores, 'useCopy'> {
  /** Sends the mail; `null` when none can be sent. */
  mailer: IStatusMailer | null;
  /** Does the work that a request leaves for after its answer. */
  afterAnswer: AfterAnswerService;
  /** Tells the team. */
  alerts: TeamAlertService;
  /** Says whether the clock may change the page now. */
  catchUpGate: ICatchUpGate;
  /** Brings a restored database up to the public page. */
  restoreCatchUp: RestoreCatchUpService;
}

/**
 * Runs the server of a status page in one process (F50, design part 1 §1): the admin, the port where readers sign up for
 * emails, and the work it does by itself.
 *
 * @remarks
 * Only the database and the public store can keep it from starting. Any other part that is off is left out.
 */
export class StatusServeService {
  /** @param parts - the modules and the adapters. */
  constructor(private readonly parts: IStatusServeParts) {}

  /**
   * Runs until it is told to stop, and then finishes what is under way.
   *
   * @param request - the settings, and whom to tell what.
   * @param signal - the first SIGINT or SIGTERM.
   * @returns once the last request is answered, the last pass is over and the database is closed.
   * @throws {StatusStoreRefusedException} when the store has half a key, or a page's first store ignores conditions.
   */
  async serve(request: IStatusServeRequest, signal: AbortSignal): Promise<void> {
    const { runnersModule, clock, statusModule, pageStoreService } = this.parts;
    const { config, configDirectory, databasePath, onDiagnostic } = request;
    const target = pageStoreService.open(config.publishTo, configDirectory, onDiagnostic);
    this.checkPrivateStores(request);
    const database = await runnersModule.openStatusDatabase(databasePath, 'create');
    try {
      await new UpgradeService(
        new SchemaStepService(database, clock),
        database,
        request.reportFailure,
      ).upgrade();
      const store = statusModule.createStore(database);
      await pageStoreService.assertFirstStoreFits(store, target, config.publishTo);
      await this.run(request, { store, target, useCopy: (use) => database.useCopy(use) }, signal);
    } finally {
      database.close();
    }
  }

  /**
   * Passes on what is wrong with a key of the monitor's history or of the backups. Each is one part of many, so it stops
   * nothing else.
   */
  private checkPrivateStores({ config, onDiagnostic }: IStatusServeRequest): void {
    const { storeCredentialsService } = this.parts;
    const { monitorHistory = [], backupTo } = config;
    const found = [
      ...monitorHistory.map((address) =>
        storeCredentialsService.checkCredentials('monitorHistory', address),
      ),
      backupTo === undefined ? null : storeCredentialsService.checkCredentials('backup', backupTo),
    ];
    found.filter((diagnostic) => diagnostic !== null).forEach(onDiagnostic);
  }

  /** Answers requests and does the work of the tick until the signal comes. */
  private async run(
    request: IStatusServeRequest,
    { store, target, useCopy }: IServedStores,
    signal: AbortSignal,
  ): Promise<void> {
    const { config, adminPort, onListening, reportFailure } = request;
    const { serverModule, runnersModule, httpRequester } = this.parts;
    const mailer =
      config.email === undefined ? null : runnersModule.createStatusMailer(config.email);
    const shared: ISharedServerParts = {
      ...{ store, target, mailer },
      afterAnswer: new AfterAnswerService(),
      alerts: serverModule.createTeamAlertService({
        ...{ store, config, httpRequester, mailer, reportFailure },
      }),
      catchUpGate: this.createGate(store),
      restoreCatchUp: this.createCatchUp(store, target),
    };
    const adminHandler = await this.createAdminHandler(request, shared, signal);
    const subscriberHandler = await this.createSubscriberHandler(request, shared);
    const loop = this.createTickLoop(request, shared, useCopy);
    const server = await new NodeHttpServerService(adminHandler, shared.afterAnswer).listen(
      adminPort,
      everyAddress,
    );
    const subscriberServer = await this.openSubscriberPort(request, subscriberHandler, shared);
    loop.start();
    onListening(server.port, subscriberServer?.port ?? null);
    await this.waitForStop(signal);
    await Promise.all([server.close(), subscriberServer?.close(), loop.stop()]);
  }

  /** @returns what answers the team. */
  private createAdminHandler(
    request: IStatusServeRequest,
    { afterAnswer, alerts, catchUpGate, mailer, restoreCatchUp, store, target }: ISharedServerParts,
    stopSignal: AbortSignal,
  ): Promise<RequestHandlerService> {
    const { config, offParts, reportFailure } = request;
    const { adminUrl, email, publicUrl, subscriberUrl, trustedProxies } = config;
    const { signIn, monitorHistory } = config;
    return this.parts.serverModule.createAdminHandler({
      ...{ store, publishTarget: target, stopSignal },
      ...{ httpRequester: this.parts.httpRequester },
      runInBackground: (work) => afterAnswer.run(work),
      ...{ generator: this.parts.generator, guardedFetch: this.parts.guardedFetch },
      ...{ adminUrl, email, publicUrl, subscriberUrl, trustedProxies, signIn, monitorHistory },
      mail:
        mailer === null ? null : { mailer, runAfterAnswer: (work): void => afterAnswer.run(work) },
      offParts,
      ...{ alerts, hasTeamAlerts: alerts.hasChannels },
      hasBackups: config.backupTo !== undefined,
      ...{ reportFailure, catchUpGate, restoreCatchUp },
      doctor: {
        ...this.parts.createDoctorSources(request),
        openReader: () => Promise.resolve(store.reader),
      },
    });
  }

  /** @returns the work the server does by itself, not started yet. */
  private createTickLoop(
    request: IStatusServeRequest,
    { alerts, catchUpGate, mailer, restoreCatchUp, store, target }: ISharedServerParts,
    useCopy: IBackupOptions['useCopy'],
  ): TickLoopService {
    const { adminUrl, email, heartbeatUrl, publicUrl, subscriberUrl } = request.config;
    const { generator, guardedFetch, httpRequester, isEmergencyFile, serverModule } = this.parts;
    return serverModule.createTickLoop({
      ...{ store, target, generator, adminUrl, publicUrl },
      feedStores: this.openFeedStores(request),
      guardedFetch,
      backups: this.openBackups(request, useCopy),
      subscriberMail:
        mailer === null || email === undefined || subscriberUrl === undefined
          ? null
          : { ...email, mailer, subscriberUrl },
      ...(heartbeatUrl === undefined ? {} : { heartbeatUrl }),
      ...{ alerts, catchUpGate, restoreCatchUp, isEmergencyFile, httpRequester },
      reportFailure: request.reportFailure,
    });
  }

  /**
   * @returns what answers readers who sign up for emails, change them or leave; `null` when `status.yml` has no address for
   *   them. Without mail the links in earlier emails still work, so that nobody is kept from leaving.
   */
  private async createSubscriberHandler(
    { config, configDirectory, reportFailure }: IStatusServeRequest,
    { afterAnswer, alerts, store, target }: ISharedServerParts,
  ): Promise<RequestHandlerService | null> {
    const { backupTo, leaveUrl, publicUrl, trustedProxies } = config;
    const subscriberUrl = config.subscriberUrl ?? leaveUrl;
    if (subscriberUrl === undefined) return null;
    return this.parts.serverModule.createSubscriberHandler({
      ...{ store, publicUrl, subscriberUrl, trustedProxies, reportFailure },
      publishTarget: target,
      backupFiles:
        backupTo === undefined ? null : this.parts.openBackupStore(backupTo, configDirectory),
      alerts,
      email: config.subscriberUrl === undefined ? null : (config.email ?? null),
      runAfterAnswer: (work) => afterAnswer.run(work),
    });
  }

  /**
   * Opens the port for subscribers. One that cannot be used, such as a port that is taken, is one part of many: the log and the
   * team hear of it, and the rest of the server works.
   */
  private async openSubscriberPort(
    { config, reportFailure, subscriberPort }: IStatusServeRequest,
    handler: RequestHandlerService | null,
    { afterAnswer, alerts }: ISharedServerParts,
  ): Promise<IRunningHttpServer | null> {
    if (handler === null) return null;
    const part = StatusConfigPart.subscriberSignUp;
    try {
      const server = await new NodeHttpServerService(handler, afterAnswer).listen(
        subscriberPort,
        everyAddress,
      );
      if (config.subscriberUrl !== undefined) await alerts.tellBack(part);
      return server;
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? String(error.code) : 'unknown';
      const reason = `the port ${String(subscriberPort)} cannot be used (${code})`;
      reportFailure(logLine`Nobody can sign up for emails or leave them: ${reason}`);
      await alerts.tellStopped(part, reason);
      return null;
    }
  }

  /** @returns what brings a restored database up to the public page. */
  private createCatchUp(store: IStatusStore, target: IPublishTarget): RestoreCatchUpService {
    const { isEmergencyFile, isSiteModel, statusModule } = this.parts;
    return statusModule.createRestoreCatchUp({ store, target, isSiteModel, isEmergencyFile });
  }

  /** @returns the one gate of this start: it opens once `emergency/` is taken in and, after a restore, an owner has looked. */
  private createGate({ reader }: IStatusStore): ICatchUpGate {
    return new RestoredGateService(reader, new CatchUpGateService(reader, this.parts.clock));
  }

  /** @returns the stores of the monitor's history; none when `status.yml` names none. */
  private openFeedStores({ config, configDirectory }: IStatusServeRequest): IFeedStore[] {
    return (config.monitorHistory ?? []).map((address) => ({
      address,
      files: this.parts.openHistoryStore(address, configDirectory),
    }));
  }

  /** @returns what backups are made from, and their store; `null` when `status.yml` names none. */
  private openBackups(
    { config: { backupTo }, configDirectory }: IStatusServeRequest,
    useCopy: IBackupOptions['useCopy'],
  ): IBackupOptions | null {
    return backupTo === undefined
      ? null
      : { files: this.parts.openBackupStore(backupTo, configDirectory), useCopy };
  }

  /** @returns once the signal has come. */
  private waitForStop(signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      if (signal.aborted) {
        resolve();
      }
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
  }
}
