import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import {
  createServer,
  type IncomingMessage,
  request as sendRequest,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStainlexCore, CryptoRandom, type IStainlexCore, SystemClock } from '@stainlex/core';
import {
  ChangeActorKind,
  IncidentState,
  type IStatusContentServices,
  type IStatusStore,
  SchemaStepService,
} from '@stainlex/status';
import { expect, vi } from 'vitest';

import type { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusServeJsonReport } from '../interfaces/i-status-serve-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** The API key of the tests, which no output may hold. */
export const sentinelKey = 'sentinel-key-of-a-script';

/** What the proxy does with a request in place of passing it on and giving back the answer. */
export type ProxyFault =
  'none' | 'loseAnswer' | 'loseRequest' | 'redirect' | 'signInPage' | 'echoKey';

/** A request as the proxy saw it. */
export interface ISeenRequest {
  method: string;
  path: string;
  changeId: string | undefined;
}

/** What a command printed. */
export interface ICommandOutput {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

/** How much is in the database. */
export interface IRowCounts {
  /** Incidents, drafts and downtimes. */
  incidents: number;
  changes: number;
}

/** Since when a database is known to be an old copy. */
interface IBehindRow {
  behindSince: number | null;
}

/** A page with its server, `status serve`, behind a proxy that can lose requests and answers. */
export class ServedPage {
  readonly core: IStainlexCore = createStainlexCore({
    clock: new SystemClock(),
    random: new CryptoRandom(),
  });

  /** Every request that came, in order. */
  readonly seen: ISeenRequest[] = [];

  /** What happens to the next requests of a method. */
  readonly faults = new Map<string, ProxyFault[]>();

  private readonly proxy: Server = createServer((request, response) => {
    this.pass(request, response);
  });

  private adminPort = 0;

  private stopServer: (() => Promise<unknown>) | null = null;

  private constructor(readonly folder: string) {}

  /** Makes the page with three components and a write key, and starts its server. */
  static async open(): Promise<ServedPage> {
    const page = new ServedPage(await mkdtemp(join(tmpdir(), 'status-admin-')));
    await new Promise<void>((resolve) => {
      page.proxy.listen(0, '127.0.0.1', resolve);
    });
    await writeFile(
      join(page.folder, 'status.yml'),
      `publicUrl: https://status.example.com\nadminUrl: ${page.adminAddress}\npublishTo: ./page\n`,
    );
    await page.fillDatabase();
    await page.startServer();
    vi.stubEnv('STAINLEX_STATUS_TOKEN', sentinelKey);
    return page;
  }

  /** The address of the proxy, which the commands take for the admin. */
  get adminAddress(): string {
    return `http://127.0.0.1:${String((this.proxy.address() as AddressInfo).port)}`;
  }

  /** Runs `stainlex status …` in the folder of the page, or in another one. */
  async run(args: readonly string[], folder = this.folder): Promise<ICommandOutput> {
    const [exitCode, reporter] = this.start(args, folder);
    const code = await exitCode;
    const { stderr, stdout } = reporter;
    expect(`${stdout}${stderr}`).not.toContain(sentinelKey);
    return { exitCode: code, stdout, stderr };
  }

  /** Does something with the services of the page, beside the server, as a command on the host does. */
  async withContent<T>(
    work: (content: IStatusContentServices, store: IStatusStore) => Promise<T>,
  ): Promise<T> {
    const { statusModule } = await this.core.loadStatus();
    const database = await (
      await this.core.loadStatus()
    ).openDatabase(join(this.folder, 'status.sqlite'));
    try {
      const store = statusModule.createStore(database);
      return await work(statusModule.createContentServices(store), store);
    } finally {
      database.close();
    }
  }

  /** Prepares a draft as the monitor's checks do. */
  async addDraft(name: string): Promise<string> {
    const actor = { kind: ChangeActorKind.monitor, id: null };
    const change = { id: `draft ${name}`, pageId: 'acme', actor };
    const { target } = await this.withContent((content) =>
      content.incidents.open(
        { seenRevision: null, change },
        { name, state: IncidentState.draft, message: 'The check cannot reach it.' },
      ),
    );
    return target.id;
  }

  /** Deletes an incident, as somebody in the admin does. */
  async deleteIncident(id: string): Promise<void> {
    const actor = { kind: ChangeActorKind.host, id: null };
    const change = { id: `delete ${id}`, pageId: 'acme', actor };
    await this.withContent(({ incidents }) => incidents.delete({ change, seenRevision: null }, id));
  }

  /** Marks the page as `status restore` does; no owner has confirmed it yet. */
  async markRestored(): Promise<void> {
    await this.withContent((_content, { outsideWrites }) =>
      outsideWrites.write([
        {
          sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, restoredAt) VALUES ('acme', 'p', 0, 1)
  ON CONFLICT (pageId) DO UPDATE SET restoredAt = 1`,
          values: [],
        },
      ]),
    );
  }

  /** Counts what is in the database. */
  async countRows(): Promise<IRowCounts> {
    const [row] = await this.withContent((_content, { reader }) =>
      reader.readAll<IRowCounts>({
        sql: 'SELECT (SELECT count(*) FROM incident) AS incidents, (SELECT count(*) FROM change) AS changes',
        values: [],
      }),
    );
    return { incidents: row?.incidents ?? 0, changes: row?.changes ?? 0 };
  }

  /** Reads since when the server knows that its database is an old copy; `null` when it is none. */
  async readBehindSince(): Promise<number | null> {
    const [row] = await this.withContent((_content, { reader }) =>
      reader.readAll<IBehindRow>({ sql: 'SELECT behindSince FROM publication', values: [] }),
    );
    return row?.behindSince ?? null;
  }

  /** Reads every file of a folder by its path. */
  async readFolder(name: string): Promise<Map<string, string>> {
    const root = join(this.folder, name);
    const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
    const paths = entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));
    const files = paths.map(async (path) => {
      const key = path.slice(root.length + 1).replaceAll('\\', '/');
      return [key, await readFile(path, 'latin1')] as const;
    });
    return new Map(await Promise.all(files));
  }

  /** Stops the server; the proxy then answers nobody. */
  async stop(): Promise<void> {
    await this.stopServer?.();
    this.stopServer = null;
  }

  /** Stops everything and deletes the folder. */
  async close(): Promise<void> {
    await this.stop();
    this.proxy.closeAllConnections();
    await new Promise((resolve) => this.proxy.close(resolve));
    vi.unstubAllEnvs();
    await rm(this.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  private start(
    args: readonly string[],
    folder: string,
  ): [Promise<ExitCode>, CapturingReporter, FakeHostProcess] {
    const reporter = new CapturingReporter();
    const hostProcess = new FakeHostProcess();
    const exitCodes = new ExitCodeService();
    const program = new CliProgramService(() => this.core, reporter, exitCodes, hostProcess);
    const exitCode = program.run(['node', 'stainlex', 'status', ...args], folder);
    return [exitCode, reporter, hostProcess];
  }

  private async startServer(): Promise<void> {
    const args = ['serve', '--admin-port', '0', '--state', 'status.sqlite', '--format', 'json'];
    const [exitCode, reporter, hostProcess] = this.start(args, this.folder);
    await vi.waitFor(() => expect(reporter.stdout).not.toBe(''), 60_000);
    this.adminPort = (JSON.parse(reporter.stdout) as IStatusServeJsonReport).adminPort;
    this.stopServer = async (): Promise<unknown> => {
      hostProcess.emit('SIGTERM');
      return exitCode;
    };
  }

  private async fillDatabase(): Promise<void> {
    await writeFile(join(this.folder, 'status.sqlite'), '');
    const database = await (
      await this.core.loadStatus()
    ).openDatabase(join(this.folder, 'status.sqlite'));
    const nowMs = Date.now();
    await new SchemaStepService(database, new SystemClock()).applyPendingSteps();
    await database.writeBatch([
      {
        sql: "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('acme', 'Acme', 'America/New_York', '{}', 'k')",
        values: [],
      },
      {
        sql: "INSERT INTO member (id, name, email, role, createdAt) VALUES ('ada', 'Ada', 'ada@example.com', 'owner', ?1)",
        values: [nowMs],
      },
      {
        sql: `INSERT INTO apiToken (id, name, tokenHash, scope, createdBy, createdAt, expiresAt)
  VALUES ('key', 'key', ?1, 'write', 'ada', ?2, ?3)`,
        values: [
          createHash('sha256').update(sentinelKey).digest('hex'),
          ...[nowMs, nowMs + 86_400_000],
        ],
      },
    ]);
    database.close();
    await this.withContent(async ({ components }) => {
      const actor = { kind: ChangeActorKind.host, id: null };
      for (const name of ['Payments API', 'Webhooks', 'Merchant dashboard']) {
        const change = { id: `add ${name}`, pageId: 'acme', actor };
        await components.create({ change, seenRevision: null }, { name });
      }
    });
  }

  /** Passes a request on to the server, unless a fault is waiting for it. */
  private pass(request: IncomingMessage, response: ServerResponse): void {
    const { headers, method = '', url: path = '' } = request;
    this.seen.push({ method, path, changeId: headers['idempotency-key']?.toString() });
    const fault = this.faults.get(method)?.shift() ?? 'none';
    const answers: Partial<Record<ProxyFault, () => void>> = {
      loseRequest: () => void request.socket.destroy(),
      redirect: () =>
        void response.writeHead(301, { Location: `${this.adminAddress}/elsewhere${path}` }).end(),
      signInPage: () =>
        void response.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>Sign in</h1>'),
      echoKey: () => {
        const message = `No [2J ${headers.authorization ?? ''}`;
        response.writeHead(403).end(JSON.stringify({ message }));
      },
    };
    const answer = this.stopServer === null ? answers.loseRequest : answers[fault];
    if (answer === undefined) {
      this.forward(request, response, fault === 'loseAnswer');
    } else {
      answer();
    }
  }

  private forward(request: IncomingMessage, response: ServerResponse, isAnswerLost: boolean): void {
    const { headers, method, url: path } = request;
    const target = { host: '127.0.0.1', port: this.adminPort, method, path, headers };
    const passed = sendRequest(target, (answer) => {
      if (isAnswerLost) {
        answer.resume().on('end', () => request.socket.destroy());
        return;
      }
      response.writeHead(answer.statusCode ?? 500, answer.headers);
      answer.pipe(response);
    });
    passed.on('error', () => request.socket.destroy());
    request.pipe(passed);
  }
}
