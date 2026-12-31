import {
  CatchUpGateService,
  type ICatchUpGate,
  type IPublishTarget,
  type IStatusStore,
  type RestoreCatchUpService,
  RestoredGateService,
  SchemaStepService,
} from '@stainlex/status';
import { AfterAnswerService, NodeHttpServerService } from '@stainlex/status-runners';
import { type IBackupOptions, type IFeedStore, UpgradeService } from '@stainlex/status-server';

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

/**
 * Runs the server of a status page in one process (F50, design part 1 §1): the admin, and the work it does by itself.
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
    const { config, offParts, adminPort, onListening, reportFailure } = request;
    const { serverModule, runnersModule, httpRequester, generator } = this.parts;
    const { adminUrl, publicUrl, heartbeatUrl, trustedProxies, signIn, email, monitorHistory } =
      config;
    const mailer = email === undefined ? null : runnersModule.createStatusMailer(email);
    const alerts = serverModule.createTeamAlertService({
      ...{ store, config, httpRequester, mailer, reportFailure },
    });
    const catchUpGate = this.createGate(store);
    const restoreCatchUp = this.createCatchUp(store, target);
    const afterAnswer = new AfterAnswerService();
    const handler = await serverModule.createAdminHandler({
      store,
      publishTarget: target,
      adminUrl,
      publicUrl,
      generator,
      trustedProxies,
      signIn,
      monitorHistory,
      mail:
        mailer === null ? null : { mailer, runAfterAnswer: (work): void => afterAnswer.run(work) },
      offParts,
      hasTeamAlerts: alerts.hasChannels,
      hasBackups: config.backupTo !== undefined,
      reportFailure,
      catchUpGate,
      restoreCatchUp,
      doctor: {
        ...this.parts.createDoctorSources(request),
        openReader: () => Promise.resolve(store.reader),
      },
    });
    const loop = serverModule.createTickLoop({
      store,
      target,
      feedStores: this.openFeedStores(request),
      backups: this.openBackups(request, useCopy),
      publicUrl,
      generator,
      ...(heartbeatUrl === undefined ? {} : { heartbeatUrl }),
      ...{ adminUrl, alerts, catchUpGate, restoreCatchUp },
      ...{ isEmergencyFile: this.parts.isEmergencyFile, httpRequester, reportFailure },
    });
    const server = await new NodeHttpServerService(handler, afterAnswer).listen(
      adminPort,
      everyAddress,
    );
    loop.start();
    onListening(server.port);
    await this.waitForStop(signal);
    await Promise.all([server.close(), loop.stop()]);
  }

  /** @returns what brings a restored database up to the public page. */
  private createCatchUp(store: IStatusStore, target: IPublishTarget): RestoreCatchUpService {
    const { isSiteModel, statusModule } = this.parts;
    return statusModule.createRestoreCatchUp({ store, target, isSiteModel });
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
