import { setImmediate as nextTurn } from 'node:timers/promises';

import type { IHttpRequester, IMonitorHttpExchange, IMonitorHttpRequest } from '@stainlex/monitor';
import { ChangeActorKind, createStatusModule, type IStatusConfig } from '@stainlex/status';
import {
  fillFullDatabase,
  fullDatabasePageId,
  fullDatabaseTimes,
} from '@stainlex/status/test-support/full-database';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';

import { emergencyValidators } from '../../../status/src/test-support/emergency-page.spec-support.js';
import type { IBackupOptions } from '../interfaces/i-backup-options.js';
import type { IFeedStore } from '../interfaces/i-feed-store.js';
import type { IStatusServerModule } from '../interfaces/i-status-server-module.js';
import type { ISubscriberMailOptions } from '../interfaces/i-subscriber-mail-options.js';
import type { TickLoopService } from '../services/tick-loop.service.js';
import { AdminAccess, type ITestServer } from './admin-access.spec-support.js';
import { FakeGuardedFetch } from './fake-guarded-fetch.spec-support.js';

/** The page's address. */
export const publicUrl = 'https://status.example.com';

/** How long a spec waits for something that must happen. */
const patienceMs = 60_000;

/**
 * Waits for work that is under way. The timers of the test may stand still meanwhile, so what comes was begun before.
 *
 * @param isReached - whether it has happened.
 */
export async function until(isReached: () => boolean | Promise<boolean>): Promise<void> {
  const giveUpAt = performance.now() + patienceMs;
  while (!(await isReached())) {
    if (performance.now() > giveUpAt) throw new Error('It never happened.');
    await nextTurn();
  }
}

/** Answers every call as a spec says, and keeps the calls. No call leaves the process. */
export class FakeHttpRequester implements IHttpRequester {
  readonly requests: IMonitorHttpRequest[] = [];

  /** What it answers. */
  status = 200;

  send(request: IMonitorHttpRequest): Promise<IMonitorHttpExchange> {
    this.requests.push(request);
    const { status } = this;
    return Promise.resolve({
      status,
      headers: {},
      body: new Uint8Array(),
      timeMs: 1,
      failure: null,
    });
  }

  /** @returns how many calls went to an address. */
  count(url: string): number {
    return this.requests.filter((request) => request.url === url).length;
  }
}

/** What the database notes about publishing. */
interface IPublicationRow {
  isPublished: 0 | 1;
  failingSince: number | null;
  lastError: string | null;
}

/** One server at work on the page. */
export interface IWorkingServer {
  /** Its connection to the database. */
  server: ITestServer;
  /** Its writer of the public store. */
  target: InMemoryPublishTarget;
  /** Its admin, with `/healthz`. */
  serverModule: IStatusServerModule;
  /** Its loop, not started yet. */
  loop: TickLoopService;
}

/** A full page in a SQLite file, an empty public store in memory, and any number of servers over the two. */
export class TickWorld {
  /** Answers for Slack and the heartbeat service. */
  readonly httpRequester = new FakeHttpRequester();

  /** Answers for the listed status pages. */
  readonly guardedFetch = new FakeGuardedFetch();

  /** What the servers logged. */
  readonly logLines: string[] = [];

  /** Says whether the clock may change the page; a test may shut it. */
  isCaughtUp = true;

  /** What the servers send the emails to subscribers with; none when `null`. */
  subscriberMail: ISubscriberMailOptions | null = null;

  private readonly target: InMemoryPublishTarget;

  private constructor(readonly access: AdminAccess) {
    this.target = new InMemoryPublishTarget(access.clock);
  }

  /** @returns a page that was never published to this store. */
  static async open(): Promise<TickWorld> {
    const access = await AdminAccess.open([]);
    access.clock.advance(fullDatabaseTimes.updateAt + 180_000 - access.clock.now().getTime());
    const { database } = access.server;
    await fillFullDatabase(database);
    // The full database has a row in every table, also in those that say what servers did before. Of a draft from the
    // monitor the team would hear at once.
    const leftOvers = [
      ...['publication', 'lease', 'stoppedPart', 'emergencyEntry', 'linkedPageRead'],
      "incident WHERE origin = 'monitor'",
    ];
    await database.writeBatch(
      leftOvers.map((rows) => ({ sql: `DELETE FROM ${rows}`, values: [] })),
    );
    return new TickWorld(access);
  }

  /**
   * Builds a server with its own connection, its own admin and its own loop.
   *
   * @param config - the parts of `status.yml` that are on.
   * @param feedStores - the stores of the monitor's history.
   * @param backupFiles - the private store of the backups; none when left out.
   */
  async buildServer(
    config: Pick<IStatusConfig, 'heartbeatUrl' | 'teamAlerts'> = {},
    feedStores: readonly IFeedStore[] = [],
    backupFiles: IBackupOptions['files'] | null = null,
  ): Promise<IWorkingServer> {
    const server = await this.access.openServer();
    const serverModule = this.access.buildServerModule();
    const target = this.target.openWriter();
    const { guardedFetch, httpRequester } = this;
    const shared = {
      store: server.store,
      httpRequester,
      reportFailure: (line: string): void => void this.logLines.push(line),
    };
    const loop = serverModule.createTickLoop({
      ...shared,
      target,
      guardedFetch,
      feedStores,
      backups:
        backupFiles === null
          ? null
          : { files: backupFiles, useCopy: (use): Promise<void> => server.database.useCopy(use) },
      publicUrl,
      subscriberMail: this.subscriberMail,
      restoreCatchUp: createStatusModule(this.access.parts).createRestoreCatchUp({
        ...{ store: server.store, target },
        isSiteModel: emergencyValidators.siteModel,
        isEmergencyFile: emergencyValidators.emergencyFile,
      }),
      generator: '9.9.9',
      ...(config.heartbeatUrl === undefined ? {} : { heartbeatUrl: config.heartbeatUrl }),
      isEmergencyFile: emergencyValidators.emergencyFile,
      catchUpGate: { isCaughtUp: () => Promise.resolve(this.isCaughtUp) },
      alerts: serverModule.createTeamAlertService({ ...shared, config, mailer: null }),
    });
    return { server, target, serverModule, loop };
  }

  /** Renames a component as a command on the host does: with a connection of its own, which tells no server. */
  async renameComponent(name: string): Promise<void> {
    const { store } = await this.access.openServer();
    const { components } = createStatusModule(this.access.parts).createContentServices(store);
    await components.change(
      {
        change: {
          id: `rename ${name}`,
          pageId: fullDatabasePageId,
          actor: { kind: ChangeActorKind.host, id: null },
        },
        seenRevision: null,
      },
      'webhooks0001',
      { name },
    );
  }

  /** @returns the front page as readers get it now; empty before the first pass. */
  readFrontPage(): string {
    return new TextDecoder().decode(this.target.files.get('index.html')?.bytes);
  }

  /** @returns whether the page is public as it is now, and no pass is under way. */
  async isPublished(): Promise<boolean> {
    const [page] = await this.access.server.store.reader.readAll<IPublicationRow>({
      sql: `SELECT publishedRevision = revision AS isPublished, failingSince, lastError
        FROM publication JOIN page ON page.id = pageId
        WHERE passStartedAt IS NULL AND NOT EXISTS (SELECT 1 FROM lease)`,
      values: [],
    });
    return page?.isPublished === 1;
  }

  /** @returns since when publishing fails, and why. */
  async readFailure(): Promise<Pick<IPublicationRow, 'failingSince' | 'lastError'> | undefined> {
    const [row] = await this.access.server.store.reader.readAll<IPublicationRow>({
      sql: 'SELECT failingSince, lastError FROM publication',
      values: [],
    });
    return row;
  }
}
