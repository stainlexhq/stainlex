import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStainlexCore, CryptoRandom, type IStainlexCore } from '@stainlex/core';
import { FakeClock } from '@stainlex/monitor/test-support';
import {
  type IPublishManifest,
  type ISiteModel,
  type IStatusStatement,
  SchemaStepService,
} from '@stainlex/status';

import type { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const componentNames = [
  ['paymentsapi1', 'Payments API'],
  ['webhooks0001', 'Webhooks'],
  ['dashboard001', 'Merchant dashboard'],
] as const;

/** Makes the rows of a component that works. */
function describeComponent(id: string, name: string, position: number): IStatusStatement[] {
  const createdAt = Date.UTC(2026, 10, 1);
  return [
    {
      sql: `INSERT INTO component (id, pageId, name, position, createdAt, updatedAt, isUptimeShown)
  VALUES (?1, 'acme', ?2, ?3, ?4, ?4, 1)`,
      values: [id, name, position, createdAt],
    },
    {
      sql: `INSERT INTO componentClaim (componentId, claimedBy, status, startedAt) VALUES (?1, 'hand', 'operational', ?2)`,
      values: [id, createdAt],
    },
    {
      sql: `INSERT INTO componentStatusSpan (id, componentId, status, startedAt) VALUES (?1, ?1, 'operational', ?2)`,
      values: [id, createdAt],
    },
  ];
}

/**
 * A folder with a page that an admin published into `page`, and no admin. The page is in New York, and it is 10:00 there on
 * Tuesday 29 December 2026.
 */
export class AbandonedPage {
  readonly clock = new FakeClock(new Date('2026-12-29T15:00:00.000Z'));

  readonly core: IStainlexCore = createStainlexCore({
    clock: this.clock,
    random: new CryptoRandom(),
  });

  private constructor(
    readonly folder: string,
    readonly publicUrl: string,
  ) {}

  /** Publishes the page, and takes the database away. */
  static async open(
    publicUrl = 'https://status.example.com',
    settings: Readonly<Record<string, string>> = {},
  ): Promise<AbandonedPage> {
    const page = new AbandonedPage(
      await mkdtemp(join(tmpdir(), 'status-without-admin-')),
      publicUrl,
    );
    const databasePath = join(page.folder, 'status.sqlite');
    await writeFile(databasePath, '');
    const database = await (await page.core.loadStatus()).openDatabase(databasePath);
    try {
      await new SchemaStepService(database, page.clock).applyPendingSteps();
      await database.writeBatch([
        {
          sql: "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('acme', 'Acme', 'America/New_York', ?1, 'k')",
          values: [JSON.stringify(settings)],
        },
        ...componentNames.flatMap(([id, name], position) => describeComponent(id, name, position)),
      ]);
    } finally {
      database.close();
    }
    await (
      await page.core.loadStatus()
    ).publish({
      ...{ databasePath, publicUrl, storeAddress: './page', directory: page.folder },
      ...{ isOtherStore: false, ownStore: null, isDryRun: false, isPlain: false },
      ...{ isOlderAllowed: false },
    });
    await rm(databasePath);
    return page;
  }

  /** Runs `stainlex status …`. */
  async run(...args: readonly string[]): Promise<[ExitCode, CapturingReporter]> {
    await this.dateFiles();
    const reporter = new CapturingReporter();
    const program = new CliProgramService(
      () => this.core,
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    );
    return [await program.run(['node', 'stainlex', 'status', ...args], this.folder), reporter];
  }

  /** Runs a command against the page's store, without the admin. */
  runWithoutAdmin(...args: readonly string[]): Promise<[ExitCode, CapturingReporter]> {
    return this.run(...args, '--without-admin', '--store', './page');
  }

  /** Reads the model readers get. */
  async readModel(folder = 'page'): Promise<ISiteModel> {
    const { site } = await this.readJson<IPublishManifest>(folder, 'publish.json');
    return this.readJson<ISiteModel>(folder, `site/${site}.json`);
  }

  /** Reads every file of a folder by its path. */
  async readFolder(name = 'page'): Promise<Map<string, string>> {
    const root = join(this.folder, name);
    const paths = await this.listPaths(root);
    const files = paths.map(async (path) => {
      const key = path.slice(root.length + 1).replaceAll('\\', '/');
      return [key, await readFile(path, 'latin1')] as const;
    });
    return new Map(await Promise.all(files));
  }

  /** Puts a file where the store has a folder, so that every write into it fails. */
  async blockFolder(name: string): Promise<void> {
    await this.freeFolder(name);
    await writeFile(join(this.folder, 'page', name), '');
  }

  /** Lets writes into a folder of the store through again. */
  async freeFolder(name: string): Promise<void> {
    await rm(join(this.folder, 'page', name), { recursive: true, force: true });
  }

  /** Deletes the folder. */
  async close(): Promise<void> {
    await rm(this.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  /**
   * Gives the files of every store the time of the page's clock. The disk gives them that of this machine, and a command refuses
   * a store whose files are more than a day ahead of its clock.
   */
  private async dateFiles(): Promise<void> {
    const now = this.clock.now();
    const paths = await this.listPaths(this.folder);
    await Promise.all(paths.map((path) => utimes(path, now, now)));
  }

  /** Lists the files below a folder; none when it is not there. */
  private async listPaths(root: string): Promise<string[]> {
    const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .sort();
  }

  private async readJson<T>(folder: string, key: string): Promise<T> {
    return JSON.parse(await readFile(join(this.folder, folder, key), 'utf8')) as T;
  }
}
