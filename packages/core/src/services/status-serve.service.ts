import { DiagnosticSeverity } from '@stainlex/diagnostics';
import {
  type IPublishTarget,
  type IStatusStore,
  NothingToTakeInService,
  SchemaStepService,
} from '@stainlex/status';
import { AfterAnswerService, NodeHttpServerService } from '@stainlex/status-runners';
import type { IFeedStore } from '@stainlex/status-server';

import { StatusStoreRefusedException } from '../exceptions/status-store-refused.exception.js';
import type { IStatusServeParts } from '../interfaces/i-status-serve-parts.js';
import type { IStatusServeRequest } from '../interfaces/i-status-serve-request.js';

/** Every address of the machine: in a container the proxy comes from outside. */
const everyAddress = '0.0.0.0';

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
    const { runnersModule, clock, statusModule, openPageStore } = this.parts;
    const { config, configDirectory, databasePath } = request;
    this.checkCredentials(request);
    const database = await runnersModule.openStatusDatabase(databasePath, 'create');
    try {
      await new SchemaStepService(database, clock).applyPendingSteps();
      const store = statusModule.createStore(database);
      const target = openPageStore(config.publishTo, configDirectory);
      await this.assertFirstStoreFits(store, target, config.publishTo);
      await this.run(request, store, target, signal);
    } finally {
      database.close();
    }
  }

  /** Refuses a key that cannot work before anything is opened, and passes on what is only worth knowing. */
  private checkCredentials({ config, onDiagnostic }: IStatusServeRequest): void {
    const diagnostic = this.parts.storeCredentialsService.checkCredentials(
      'page',
      config.publishTo,
    );
    if (diagnostic?.severity === DiagnosticSeverity.error) {
      throw new StatusStoreRefusedException(diagnostic);
    }
    if (diagnostic !== null) {
      onDiagnostic(diagnostic);
    }
    // The monitor is one part of many, so half a key there stops nothing else.
    for (const address of config.monitorHistory ?? []) {
      const found = this.parts.storeCredentialsService.checkCredentials('monitorHistory', address);
      if (found !== null) onDiagnostic(found);
    }
  }

  /**
   * Tests the store until something was published there once. After that a store that is down must not keep the admin from
   * starting.
   */
  private async assertFirstStoreFits(
    { reader }: IStatusStore,
    target: IPublishTarget,
    address: string,
  ): Promise<void> {
    const publications = await reader.readAll({
      sql: 'SELECT 1 FROM publication WHERE publishedAt IS NOT NULL',
      values: [],
    });
    if (publications.length > 0) {
      return;
    }
    const diagnostic = await this.parts.storeConditionCheckService.check(target, address);
    if (diagnostic !== null) {
      throw new StatusStoreRefusedException(diagnostic);
    }
  }

  /** Answers requests and does the work of the tick until the signal comes. */
  private async run(
    request: IStatusServeRequest,
    store: IStatusStore,
    target: IPublishTarget,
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
    const catchUpGate = new NothingToTakeInService();
    const afterAnswer = new AfterAnswerService();
    const handler = await serverModule.createAdminHandler({
      store,
      publishTarget: target,
      adminUrl,
      publicUrl,
      trustedProxies,
      signIn,
      monitorHistory,
      mail:
        mailer === null ? null : { mailer, runAfterAnswer: (work): void => afterAnswer.run(work) },
      offParts,
      hasTeamAlerts: alerts.hasChannels,
      reportFailure,
      catchUpGate,
    });
    const loop = serverModule.createTickLoop({
      store,
      target,
      feedStores: this.openFeedStores(request),
      publicUrl,
      generator,
      ...(heartbeatUrl === undefined ? {} : { heartbeatUrl }),
      ...{ adminUrl, alerts, catchUpGate },
      httpRequester,
      reportFailure,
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

  /** @returns the stores of the monitor's history; none when `status.yml` names none. */
  private openFeedStores({ config, configDirectory }: IStatusServeRequest): IFeedStore[] {
    return (config.monitorHistory ?? []).map((address) => ({
      address,
      files: this.parts.openHistoryStore(address, configDirectory),
    }));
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
