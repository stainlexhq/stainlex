import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';

import type { ILiveDocument, IPublishManifest, ISiteModel } from '@stainlex/status';
import { findPrivateStrings } from '@stainlex/status/test-support/private-strings';
import { expect } from 'vitest';

import type { IStatusChangeJsonReport } from '../../apps/cli/src/interfaces/i-status-change-json-report.js';
import type { IStatusServeJsonReport } from '../../apps/cli/src/interfaces/i-status-serve-json-report.js';
import { type IProcessEnd, type IProcessPlace, TestProcess } from './f50-cli-process.ts';
import { makePageDatabase } from './f50-page-seed.ts';
import {
  FolderPageStore,
  type IPageStore,
  type PublicAddress,
  S3PageStore,
} from './f50-page-store.ts';
import { S3Store } from './f50-s3-store.ts';

/** How long something may take that must happen: more than the two minutes for which a killed server keeps its lease. */
const patienceMs = 200_000;

/** The kinds of store a page is tried on. */
export type StoreKind = 'a folder' | 'an S3 store';

/** Where the server and the commands of the host run. */
export interface IStatusHost {
  /** Starts `stainlex status …`. */
  start(args: readonly string[], place: IProcessPlace): TestProcess;
  /** Reads rows of the database, beside whoever has it open. */
  readRows<T>(databasePath: string, sql: string, values: readonly string[]): T[];
}

/** The machine of the test. */
const thisMachine: IStatusHost = {
  start: (args, place) => TestProcess.startStatus(args, place),
  readRows: <T>(databasePath: string, sql: string, values: readonly string[]): T[] => {
    const database = new DatabaseSync(databasePath, { readOnly: true });
    try {
      return database.prepare(sql).all(...values) as T[];
    } finally {
      database.close();
    }
  },
};

/** The secrets of the host. None of them is on a laptop. */
const hostSecrets = {
  SMTP_URL: 'smtp://MarkedPrivateUser:MarkedPrivatePassword@127.0.0.1:9',
  GITHUB_CLIENT_SECRET: 'MarkedPrivateClientSecret',
};

/** @returns `status.yml` of a host with every part that can be private, each with a mark. */
function describeHost(publicUrl: string, store: string): string {
  return `# MarkedPrivateRemark
publicUrl: ${publicUrl}
adminUrl: https://markedprivate-admin.example.net
publishTo: '${store}'
backupTo: ./MarkedPrivateBackups
monitorHistory: ./MarkedPrivateHistory
email: { smtpUrl: '{{env.SMTP_URL}}', from: MarkedPrivate <markedprivate@example.com> }
teamAlerts: { email: [markedprivate-team@example.com] }
signIn:
  github: { organisation: markedprivate, clientId: MarkedPrivateClient, clientSecret: '{{env.GITHUB_CLIENT_SECRET}}' }
`;
}

/**
 * Waits until something is so. No order of a test hangs on how long that takes.
 *
 * @param what - it, for the message when it never happens.
 * @param isReached - whether it is so.
 * @param limitMs - after how long it counts as never.
 */
export async function until(
  what: string,
  isReached: () => Promise<boolean>,
  limitMs = patienceMs,
): Promise<void> {
  const giveUpAt = performance.now() + limitMs;
  while (!(await isReached())) {
    if (performance.now() > giveUpAt) throw new Error(`It never happened: ${what}`);
    await pause(100);
  }
}

/**
 * A page with its server, its store and its readers, and any number of laptops (F50, task 1743). All commands are processes of
 * their own from the built command line.
 */
export class StatusStage {
  /** The running server; `null` while it is dead. */
  private server: TestProcess | null = null;
  /** The variables of the host, beside the key of the store. */
  hostVariables: Readonly<Record<string, string>> = hostSecrets;
  /** Where the host is. */
  host: IStatusHost = thisMachine;
  private readonly processes: TestProcess[] = [];

  private constructor(
    private readonly folder: string,
    /** The public store. */
    readonly store: IPageStore,
    /** Where readers open the page. */
    readonly address: PublicAddress,
  ) {}

  /** Makes a page that nobody has published yet. */
  static async open(kind: StoreKind, address: PublicAddress): Promise<StatusStage> {
    const folder = await mkdtemp(join(tmpdir(), 'stainlex-f50-'));
    const store =
      kind === 'a folder'
        ? new FolderPageStore(join(folder, 'page'))
        : new S3PageStore(await S3Store.open());
    const stage = new StatusStage(folder, store, address);
    await stage.setUp();
    await makePageDatabase(stage.databasePath);
    return stage;
  }

  /** Makes a page like another one, whose server is dead. The address shows this one from now on. */
  static async copy(source: StatusStage): Promise<StatusStage> {
    const folder = await mkdtemp(join(tmpdir(), 'stainlex-f50-'));
    const store =
      source.store instanceof S3PageStore
        ? await S3PageStore.copy(source.store)
        : await FolderPageStore.copy(
            new FolderPageStore(source.store.address),
            join(folder, 'page'),
          );
    const stage = new StatusStage(folder, store, source.address);
    await stage.setUp();
    for (const ending of ['', '-wal']) {
      await cp(`${source.databasePath}${ending}`, `${stage.databasePath}${ending}`, {
        force: true,
      }).catch((error: unknown) => {
        // A server that had written all of it back has left no such file.
        if (ending === '') throw error;
      });
    }
    return stage;
  }

  /** The folder of the server. */
  get hostFolder(): string {
    return join(this.folder, 'host');
  }

  /** The database, on the host. */
  get databasePath(): string {
    return join(this.hostFolder, 'status.sqlite');
  }

  /** The folder a laptop runs its commands in. */
  get laptopFolder(): string {
    return join(this.folder, 'laptop');
  }

  /** The store, to hold back its calls. @throws Error when the page is in a folder. */
  get s3(): S3Store {
    if (this.store instanceof S3PageStore) return this.store.s3;
    throw new Error('This page is in a folder.');
  }

  /** @returns a laptop: an empty folder, and the key of the store as the only secret. */
  describeLaptop(owner = 'laptop'): IProcessPlace {
    return { folder: this.laptopFolder, environment: this.store.describeKey(owner) };
  }

  /**
   * Starts the server, and waits until its admin answers.
   *
   * @param ports - the flags that say on which ports.
   * @returns the address of the admin on this machine.
   */
  async serve(ports: readonly string[] = ['--admin-port', '0']): Promise<string> {
    this.server = this.startOnHost(['serve', ...ports, '--format', 'json']);
    const { adminPort } = await this.server.readDocument<IStatusServeJsonReport>();
    return `http://127.0.0.1:${String(adminPort)}`;
  }

  /** The process of the server. */
  get serverProcess(): TestProcess {
    if (this.server === null) throw new Error('The server is dead.');
    return this.server;
  }

  /** Kills the server: no signal that it could answer, no last pass, no lease given up. */
  async killServer(): Promise<void> {
    const { exitCode, signal } = await this.serverProcess.kill();
    expect([exitCode, signal]).toEqual([null, 'SIGKILL']);
    this.server = null;
  }

  /** Starts a command on the host, which has every secret. */
  startOnHost(args: readonly string[]): TestProcess {
    const environment = { ...this.hostVariables, ...this.store.describeKey('server') };
    return this.keep(
      this.host.start([...args, '--state', this.databasePath], {
        folder: this.hostFolder,
        environment,
      }),
    );
  }

  /** Starts a command on a laptop. */
  startOnLaptop(args: readonly string[], owner = 'laptop'): TestProcess {
    return this.start(args, this.describeLaptop(owner));
  }

  /** Starts a change without the admin. */
  startChange(owner: string, ...args: readonly string[]): TestProcess {
    const place = ['--without-admin', '--store', this.store.address, '--format', 'json'];
    return this.startOnLaptop([...args, ...place], owner);
  }

  /** Makes a change without the admin. */
  change(...args: readonly string[]): Promise<IStatusChangeJsonReport> {
    return readChange(this.startChange('laptop', ...args));
  }

  /** Starts something that ends with the stage at the latest. */
  start(args: readonly string[], place: IProcessPlace): TestProcess {
    return this.keep(TestProcess.startStatus(args, place));
  }

  /** Lets a process end with the stage at the latest. */
  keep(process: TestProcess): TestProcess {
    this.processes.push(process);
    return process;
  }

  /** Reads rows of the database, beside whoever has it open. */
  readRows<T>(sql: string, ...values: readonly string[]): T[] {
    return this.host.readRows<T>(this.databasePath, sql, values);
  }

  /** Writes to the database while the server is dead. */
  writeRows(sql: string, ...values: ReadonlyArray<string | number>): void {
    const database = new DatabaseSync(this.databasePath);
    try {
      database.prepare(sql).run(...values);
    } finally {
      database.close();
    }
  }

  /** Waits until the server has published all it has, and has dealt with some changes that were made without it. Emails may still go out. */
  async waitForCatchUp(fileIds: readonly string[] = [], limitMs?: number): Promise<void> {
    const isCaughtUp = async (): Promise<boolean> => {
      const [page] = this.readRows(
        `SELECT 1 FROM publication JOIN page ON page.id = pageId
  WHERE takenInAt IS NOT NULL AND publishedRevision = revision AND passStartedAt IS NULL AND behindSince IS NULL
    AND NOT EXISTS (SELECT 1 FROM lease WHERE id <> 'mail')`,
      );
      const entries = this.readRows<{ id: string; state: string }>(
        'SELECT id, state FROM emergencyEntry',
      );
      const isRead = fileIds.every((id) => entries.some((entry) => entry.id === id));
      const left = await this.listEmergencyIds();
      const isCleared = entries.every(
        ({ id, state }) => state === 'conflict' || !left.includes(id),
      );
      return page !== undefined && isRead && isCleared;
    };
    await until('the server has caught up', isCaughtUp, limitMs);
  }

  /** @returns the ids of the changes in `emergency/`. */
  async listEmergencyIds(): Promise<string[]> {
    return [...(await this.store.readAll()).keys()].flatMap(
      (key) => /^emergency\/(\w+)\.json$/u.exec(key)?.[1] ?? [],
    );
  }

  /** Reads a file as a reader gets it. @throws Error when it is not there. */
  async fetchBytes(path: string): Promise<Buffer> {
    const response = await fetch(`${this.address.url}/${path}`);
    if (!response.ok) throw new Error(`${path} answered ${String(response.status)}`);
    return Buffer.from(await response.arrayBuffer());
  }

  /** Reads a text file as a reader gets it. */
  async fetchText(path: string): Promise<string> {
    return (await this.fetchBytes(path)).toString('utf8');
  }

  /** Reads a JSON file as a reader gets it. */
  async fetchJson<T>(path: string): Promise<T> {
    return JSON.parse(await this.fetchText(path)) as T;
  }

  /** Reads what the page says, from its address. */
  async fetchModel(): Promise<ISiteModel> {
    const { site } = await this.fetchJson<IPublishManifest>('publish.json');
    return this.fetchJson<ISiteModel>(`site/${site}.json`);
  }

  /** Checks that readers get one edition of the page: every file is the one that `publish.json` lists, and has no private text. */
  async expectWholePage(): Promise<void> {
    const manifest = await this.fetchJson<IPublishManifest>('publish.json');
    const live = await this.fetchJson<ILiveDocument>('live.json');
    expect(live.serial).toBe(manifest.serial);
    const wrong: string[] = [];
    for (const [key, { sha256 }] of Object.entries(manifest.files)) {
      const body = await this.fetchBytes(key).catch(() => '');
      if (createHash('sha256').update(body).digest('hex') !== sha256) wrong.push(key);
    }
    expect(wrong).toEqual([]);
    expect((await this.fetchModel()).serial).toBe(manifest.serial);
    await this.expectNothingPrivate();
  }

  /** Checks that no private text is anywhere in the store, in the name of a file neither. @returns the paths of the files. */
  async expectNothingPrivate(): Promise<string[]> {
    const files = await this.store.readAll();
    const found = [...files].flatMap(([key, body]) =>
      findPrivateStrings(`${key}\n${Buffer.from(body).toString('latin1')}`).map(
        (text) => `${text} in ${key}`,
      ),
    );
    expect(found).toEqual([]);
    return [...files.keys()];
  }

  /** Ends every process, and deletes every file. */
  async close(): Promise<void> {
    await Promise.all(this.processes.map((process) => process.kill()));
    await this.store.close();
    if (this.address.store === this.store) this.address.store = null;
    await rm(this.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }

  private async setUp(): Promise<void> {
    this.address.store = this.store;
    await Promise.all([mkdir(this.hostFolder), mkdir(this.laptopFolder)]);
    await writeFile(
      join(this.hostFolder, 'status.yml'),
      describeHost(this.address.url, this.store.address),
    );
  }
}

/** Waits for a command that must have worked. */
export async function expectSuccess(process: TestProcess): Promise<IProcessEnd> {
  const end = await process.ended;
  expect([end.exitCode, end.stderr]).toEqual([0, '']);
  return end;
}

/** Waits for a change that readers must see, and reads its JSON. */
export async function readChange(process: TestProcess): Promise<IStatusChangeJsonReport> {
  const report = JSON.parse((await expectSuccess(process)).stdout) as IStatusChangeJsonReport;
  expect([report.isRecorded, report.isPublished, report.error]).toEqual([true, true, null]);
  return report;
}
