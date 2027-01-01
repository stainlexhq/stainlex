import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { connect } from 'node:tls';

import { NodeGuardedFetchService } from '../../packages/status-runners/src/services/node-guarded-fetch.service.js';
import {
  testOnlyHttpsCertificate,
  testOnlyHttpsPrivateKey,
} from '../../packages/status-runners/src/services/test-only-https.spec-support.js';
import type { TickLoopService } from '../../packages/status-server/src/services/tick-loop.service.js';
import {
  FakeHttpRequester,
  until,
} from '../../packages/status-server/src/test-support/tick-world.spec-support.js';
import type { ILiveDocument } from '../../packages/status/src/interfaces/i-live-document.js';
import type { IApiV2Summary } from '../../packages/status/src/interfaces/i-api-v2-summary.js';
import { createStatusModule } from '../../packages/status/src/status.module.js';
import { emergencyValidators } from '../../packages/status/src/test-support/emergency-page.spec-support.js';
import { StatusAdminStage } from './status-admin-stage.ts';

/** What every other page writes about its incident. No word of it may be in a file of ours. */
export const foreignWords = 'Words that another team wrote';

/** The addresses that the DNS of the test gives: public ones, so that every check of the guarded fetch lets them pass. */
const publicAddress = '1.0.0.1';

/** The status pages of a company, on this machine, over real HTTPS (F50, hub design H4). */
class ForeignPages {
  /** What each host says of itself; `none` when it is not here. */
  readonly indicators = new Map<string, string>();
  /** The hosts that take a connection and hang up. */
  readonly stopped = new Set<string>();
  private readonly server: Server;

  constructor() {
    const tls = { cert: testOnlyHttpsCertificate, key: testOnlyHttpsPrivateKey };
    this.server = createServer(tls, (request, response) => {
      const host = request.headers.host ?? '';
      if (this.stopped.has(host)) {
        request.socket.destroy();
        return;
      }
      const isSummary = request.url === '/api/v2/summary.json';
      const indicator = this.indicators.get(host) ?? 'none';
      const incidents = indicator === 'none' ? [] : [{ name: foreignWords, status: 'identified' }];
      const summary = {
        page: { id: host, name: `Larkmoor ${host.split('.')[0] ?? ''}` },
        status: { indicator, description: foreignWords },
        incidents,
      };
      response
        .writeHead(isSummary ? 200 : 404, { 'Content-Type': 'application/json' })
        .end(isSummary ? JSON.stringify(summary) : '{}');
    });
  }

  /** Starts to listen. */
  async open(): Promise<void> {
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
  }

  /** @returns the fetch of a real server, whose connections end on this machine once every check has passed. */
  createFetch(): NodeGuardedFetchService {
    const dns = { readAddresses: (): Promise<string[]> => Promise.resolve([publicAddress]) };
    return new NodeGuardedFetchService(dns, '0.0.0-test', ({ servername }) =>
      connect({
        ...{ host: '127.0.0.1', port: (this.server.address() as AddressInfo).port },
        ...{ ca: testOnlyHttpsCertificate, checkServerIdentity: () => undefined },
        ...(servername === undefined ? {} : { servername }),
      }),
    );
  }

  /** Stops. */
  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }
}

/** A hub from the admin's screens to the public files, with the pages it lists behind it (F50, task 1859). */
export class HubStage {
  private constructor(
    /** The admin that somebody uses. */
    readonly admin: StatusAdminStage,
    /** The pages that it lists. */
    readonly pages: ForeignPages,
  ) {}

  /** Opens the admin of a page without components of its own; close it after the test. */
  static async open(): Promise<HubStage> {
    const pages = new ForeignPages();
    await pages.open();
    const admin = await StatusAdminStage.open({ guardedFetch: pages.createFetch() });
    const { content } = admin.screens;
    for (const { id } of await content.components.list('page')) {
      await content.components.archive(admin.screens.asMember('owner'), id);
    }
    return new HubStage(admin, pages);
  }

  /** Lets some minutes pass, with a server that does its work once in each. */
  async passMinutes(count: number): Promise<void> {
    const { clock } = this.admin.screens.access;
    for (let minute = 0; minute < count; minute += 1) {
      clock.advance(60_000);
      const loop = this.createLoop();
      loop.start();
      const now = clock.now().getTime();
      await until(
        () => Date.parse(this.readJson<ILiveDocument>('live.json')?.checkedAt ?? '') === now,
      );
      await loop.stop();
    }
  }

  /** @returns every public file as text, by key. */
  readFiles(): ReadonlyMap<string, string> {
    return new Map(
      [...this.listFiles()].map(([key, bytes]) => [key, Buffer.from(bytes).toString()]),
    );
  }

  /** @returns every public file, by key. */
  listFiles(): ReadonlyMap<string, Uint8Array> {
    const { files } = this.admin.screens.access.publishTarget;
    return new Map([...files].map(([key, { bytes }]) => [key, bytes]));
  }

  /** @returns the public summary. */
  readSummary(): IApiV2Summary {
    const summary = this.readJson<IApiV2Summary>('api/v2/summary.json');
    if (summary === null) throw new Error('nothing was published');
    return summary;
  }

  /** Stops everything and deletes the database. */
  async close(): Promise<void> {
    await this.admin.close();
    await this.pages.close();
  }

  private readJson<T>(key: string): T | null {
    const bytes = this.listFiles().get(key);
    return bytes === undefined ? null : (JSON.parse(Buffer.from(bytes).toString()) as T);
  }

  private createLoop(): TickLoopService {
    const { access } = this.admin.screens;
    const { store } = access.server;
    const serverModule = access.buildServerModule();
    const httpRequester = new FakeHttpRequester();
    const reportFailure = (line: string): never => {
      throw new Error(line);
    };
    const target = access.publishTarget;
    return serverModule.createTickLoop({
      ...{ store, target, httpRequester, reportFailure, feedStores: [], backups: null },
      ...{ publicUrl: 'https://status.example.com', generator: '0.0.0-test' },
      guardedFetch: this.pages.createFetch(),
      restoreCatchUp: createStatusModule(access.parts).createRestoreCatchUp({
        ...{ store, target, isSiteModel: emergencyValidators.siteModel },
        isEmergencyFile: emergencyValidators.emergencyFile,
      }),
      isEmergencyFile: emergencyValidators.emergencyFile,
      catchUpGate: { isCaughtUp: () => Promise.resolve(true) },
      alerts: serverModule.createTeamAlertService({
        ...{ store, httpRequester, reportFailure, config: {}, mailer: null },
      }),
    });
  }
}
