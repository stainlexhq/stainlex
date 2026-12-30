import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  cliResultSchemaVersion,
  createStainlexCore,
  CryptoRandom,
  type IStainlexCore,
} from '@stainlex/core';
import { FakeClock } from '@stainlex/monitor/test-support';
import {
  type IPublishManifest,
  type IStatusStatement,
  type IStatusStore,
  LeaseName,
  SchemaStepService,
  toAssetKey,
} from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import type { IStatusPublishJsonReport } from '../interfaces/i-status-publish-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const incidentAtMs = Date.UTC(2025, 2, 10, 9);
const pastId = 'pastoutage01';
const pastPageKeys = [`api/v2/incidents/${pastId}.json`, 'history/2025-03', `incidents/${pastId}`];
const logo = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

let clock: FakeClock;
let folder: string;
let core: IStainlexCore;
let publicSite: Server;
/** The files the public address answers for with an error. */
let brokenKeys: Set<string>;

/** Runs a command line in the folder of the test. */
async function run(...args: readonly string[]): Promise<[ExitCode, CapturingReporter]> {
  const reporter = new CapturingReporter();
  const program = new CliProgramService(
    () => core,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  );
  const line = ['node', 'stainlex', 'status', ...args, '--state', 'status.sqlite'];
  return [await program.run(line, folder), reporter];
}

/** Runs a publish and reads its JSON document. */
async function publishAsJson(
  ...args: readonly string[]
): Promise<[ExitCode, IStatusPublishJsonReport]> {
  const [exitCode, { stdout, stderr }] = await run('publish', ...args, '--format', 'json');
  expect(stderr).toBe('');
  return [exitCode, JSON.parse(stdout) as IStatusPublishJsonReport];
}

/** Writes to the database past every rule, as a test may. */
async function writeDatabase(...statements: readonly IStatusStatement[]): Promise<void> {
  const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
  try {
    await database.writeBatch(statements);
  } finally {
    database.close();
  }
}

/** Opens the store of the database for as long as some work takes. */
async function withStore<T>(work: (store: IStatusStore) => Promise<T>): Promise<T> {
  const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
  try {
    return await work((await core.loadStatus()).statusModule.createStore(database));
  } finally {
    database.close();
  }
}

/** Makes the log row of a change to the past incident, and moves the page's revision to it. */
function describeIncidentChange(id: string, revision: number): IStatusStatement[] {
  return [
    {
      sql: `INSERT INTO change (id, pageId, guard, at, actorKind, action, targetKind, targetId, detailJson, mark)
  VALUES (?1, 'acme', 1, ?2, 'member', 'test', 'incident', ?3, ?4, 'mark of ' || ?1)`,
      values: [id, clock.now().getTime(), pastId, JSON.stringify({ revision })],
    },
    { sql: 'UPDATE page SET revision = ?1', values: [revision] },
  ];
}

/** Puts an incident of March 2025 into the database. */
function addPastIncident(): Promise<void> {
  return writeDatabase(
    {
      sql: `INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt, publishedAt, resolvedAt)
  VALUES (?1, 'acme', 'incident', 'resolved', 'Exports were late', 'minor', 'person', ?2, ?2, ?2, ?2, ?2)`,
      values: [pastId, incidentAtMs],
    },
    ...describeIncidentChange('opened', 2),
  );
}

/** Reads every file of a folder by its path; nothing when it is not there. */
async function readFolder(name: string): Promise<Map<string, string>> {
  const root = join(folder, name);
  const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
  const paths = entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  const files = await Promise.all(
    paths.map(
      async (path) =>
        [
          path.slice(root.length + 1).replaceAll('\\', '/'),
          await readFile(path, 'latin1'),
        ] as const,
    ),
  );
  return new Map(files);
}

/** Reads a published file as a web server over the folder does. */
async function readPublished(name: string, key: string): Promise<Buffer | null> {
  const path = join(folder, name, key);
  return readFile(path)
    .catch(() => readFile(join(path, 'index.html')))
    .catch(() => null);
}

/** Reads the `publish.json` of a folder. */
async function readManifest(name: string): Promise<IPublishManifest> {
  return JSON.parse(String(await readPublished(name, 'publish.json'))) as IPublishManifest;
}

beforeEach(async () => {
  clock = new FakeClock(new Date('2026-12-29T10:00:00.000Z'));
  folder = await mkdtemp(join(tmpdir(), 'status-publish-'));
  core = createStainlexCore({ clock, random: new CryptoRandom() });
  brokenKeys = new Set();
  publicSite = createServer((request, response) => {
    const key = (request.url ?? '').slice(1);
    void readPublished('page', key).then((body) => {
      const isBroken = body === null || brokenKeys.has(key);
      response.writeHead(isBroken ? 404 : 200).end(isBroken ? '' : body);
    });
  });
  await new Promise<void>((resolve) => {
    publicSite.listen(0, '127.0.0.1', resolve);
  });
  const { port } = publicSite.address() as AddressInfo;
  await writeFile(
    join(folder, 'status.yml'),
    `publicUrl: http://127.0.0.1:${String(port)}\npublishTo: ./page\n`,
  );
  await writeFile(join(folder, 'status.sqlite'), '');
  const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
  await new SchemaStepService(database, clock).applyPendingSteps();
  database.close();
  await writeDatabase({
    sql: "INSERT INTO page (id, name, timeZone, settingsJson, suppressionKey) VALUES ('acme', 'Acme', 'UTC', '{}', 'k')",
    values: [],
  });
});

afterEach(async () => {
  await new Promise((resolve) => publicSite.close(resolve));
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('stainlex status publish (F50, task 1740)', () => {
  it('publishes to the store of status.yml, and says when nothing changed', async () => {
    const loadServerModule = vi.spyOn(await core.loadStatus(), 'loadServerModule');
    const [firstCode, { stdout, stderr }] = await run('publish');
    const before = await readFolder('page');
    const [secondCode, second] = await run('publish');

    expect([firstCode, stdout, stderr]).toEqual([
      ExitCode.success,
      'The page is published to ./page.\n',
      '',
    ]);
    expect(before.get('index.html')).toContain('Acme');
    expect([secondCode, second.stdout]).toEqual([
      ExitCode.success,
      'The newest page is in ./page already.\n',
    ]);
    // The clock stands still, so not even live.json differs.
    expect(await readFolder('page')).toEqual(before);
    expect(loadServerModule).not.toHaveBeenCalled();
    await expect(
      withStore(({ reader }) =>
        reader.readAll({
          sql: 'SELECT publishedRevision, passStartedAt FROM publication',
          values: [],
        }),
      ),
    ).resolves.toEqual([{ publishedRevision: 1, passStartedAt: null }]);
  });

  it('says what it would write with --dry-run, and writes nothing', async () => {
    const [exitCode, report] = await publishAsJson('--dry-run');
    const planned = report.plannedChanges;

    expect(exitCode).toBe(ExitCode.success);
    expect(await readFolder('page')).toEqual(new Map());
    await expect(
      withStore(({ reader }) =>
        reader.readAll({
          sql: 'SELECT id FROM lease UNION SELECT pageId FROM publication',
          values: [],
        }),
      ),
    ).resolves.toEqual([]);

    await run('publish');
    const listed = Object.keys((await readManifest('page')).files);
    expect(planned?.writtenKeys).toEqual([...listed, 'live.json', 'publish.json'].sort());
    expect(planned?.deletedKeys).toEqual([]);

    const [, { stdout }] = await run('publish', '--dry-run');
    expect(stdout).toBe('Would write live.json\nNothing was written to ./page.\n');
  });

  it('lists what a deletion takes away, and does not say that it put anything back', async () => {
    await addPastIncident();
    await run('publish');
    await writeDatabase(
      { sql: 'DELETE FROM incident', values: [] },
      ...describeIncidentChange('deleted', 3),
    );
    await writeFile(join(folder, 'page', 'index.html'), 'Somebody else was here.');
    const before = await readFolder('page');
    const [, report] = await publishAsJson('--dry-run');

    expect(report.plannedChanges?.deletedKeys).toEqual([
      `api/v2/incidents/${pastId}.json`,
      `incidents/${pastId}`,
      expect.stringMatching(/^site\//),
    ]);
    expect(report.plannedChanges?.writtenKeys).toContain('index.html');
    expect(report.diagnostics).toEqual([]);
    expect(await readFolder('page')).toEqual(before);
  });

  it("leaves the team's own CSS, header and footer out with --plain, until the server publishes", async () => {
    const custom = {
      customCss: 'body { display: none; }',
      customHeaderHtml: '<p>Own header</p>',
      customFooterHtml: '<p>Own footer</p>',
    };
    await writeDatabase({
      sql: 'UPDATE page SET settingsJson = ?1',
      values: [JSON.stringify(custom)],
    });
    const readFront = async (): Promise<string> => String(await readPublished('page', ''));
    const countStyles = (page: string): number => page.split('rel="stylesheet"').length - 1;
    await run('publish');
    const styled = await readFront();
    expect(styled).toContain('Own header');
    expect(countStyles(styled)).toBe(2);

    const [exitCode, { stdout }] = await run('publish', '--plain');

    expect(exitCode).toBe(ExitCode.success);
    const plain = await readFront();
    expect(plain).not.toMatch(/Own (?:header|footer)/);
    expect(plain).toContain('class="status-header"');
    expect(countStyles(plain)).toBe(1);
    expect(stdout).toContain('without your own CSS, header and footer');
    expect(stdout).toContain('Clear those fields under Look and settings in the admin too');
    // The database keeps the texts, so the next pass of the server has them again.
    await run('publish');
    expect(await readFront()).toContain('Own header');
  });

  it('writes nothing while somebody else publishes, and says who', async () => {
    const lease = await withStore(({ leases }) => leases.take(LeaseName.publish));
    const [exitCode, { stdout, stderr }] = await run('publish');

    expect([exitCode, stdout]).toEqual([ExitCode.failed, '']);
    expect(stderr).toContain('stainlex status serve');
    expect(stderr).toContain(lease?.holder);
    expect(stderr).toContain('2026-12-29T10:02:00.000Z');
    expect(await readFolder('page')).toEqual(new Map());
    expect((await publishAsJson('--dry-run'))[0]).toBe(ExitCode.success);
  });

  it('publishes a backup at once that was made while the server published', async () => {
    await run('publish');
    const database = await (await core.loadStatus()).openDatabase(join(folder, 'status.sqlite'));
    const { leases } = (await core.loadStatus()).statusModule.createStore(database);
    expect(await leases.take(LeaseName.publish)).not.toBeNull();
    const backup = await database.backUp();
    database.close();
    await writeFile(join(folder, 'status.sqlite'), backup);

    const [exitCode, { stdout }] = await run('publish', '--to', './new', '--allow-older');
    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toContain('The page is published to ./new.');
  });

  it('gives its lease back, also when it fails', async () => {
    await writeDatabase({ sql: 'DELETE FROM page', values: [] });
    const [exitCode, { stderr }] = await run('publish');

    expect(exitCode).toBe(ExitCode.failed);
    expect(stderr).toContain('no status page in this database yet');
    await expect(
      withStore(({ reader }) => reader.readAll({ sql: 'SELECT id FROM lease', values: [] })),
    ).resolves.toEqual([]);
  });

  it('needs publicUrl, and publishTo only without --to', async () => {
    await writeFile(join(folder, 'status.yml'), 'publicUrl: https://status.example.com\n');
    const [exitCode, { stderr }] = await run('publish');

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('publishTo');
    const moved = await publishAsJson('--to', './new', '--dry-run', '--allow-older');
    expect(moved[0]).toBe(ExitCode.success);
  });
});

describe('stainlex status publish --to (F50, task 1740)', () => {
  /** Publishes a page with a logo and an incident that the database then forgets, as an older backup does. */
  async function publishAndForget(): Promise<string> {
    const logoKey = await toAssetKey(logo, 'png');
    await writeDatabase({
      sql: 'UPDATE page SET settingsJson = ?1',
      values: [JSON.stringify({ logoKey })],
    });
    await copyFile(join(folder, 'status.sqlite'), join(folder, 'backup.sqlite'));
    await addPastIncident();
    await run('publish');
    // The admin stores the images itself.
    await writeFile(join(folder, 'page', logoKey), logo);
    await copyFile(join(folder, 'backup.sqlite'), join(folder, 'status.sqlite'));
    // `status restore` put the backup there, the server took back what is public, and an owner has looked.
    await writeDatabase({
      sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, takenBackChangeMark)
  VALUES ('acme', 'p', 0, 'mark of opened')
  ON CONFLICT (pageId) DO UPDATE SET takenBackChangeMark = excluded.takenBackChangeMark`,
      values: [],
    });
    return logoKey;
  }

  it('publishes to another store and copies the old pages', async () => {
    const logoKey = await publishAndForget();
    const [exitCode, report] = await publishAsJson('--to', './new');

    expect(exitCode).toBe(ExitCode.success);
    expect(report).toMatchObject({
      ...{ schemaVersion: cliResultSchemaVersion, storeAddress: './new', result: 'published' },
      ...{ missingKeys: [], diagnostics: [], plannedChanges: null },
    });
    for (const key of [...pastPageKeys, logoKey]) {
      expect(await readPublished('new', key), key).toEqual(await readPublished('page', key));
    }
    const { files, images } = await readManifest('new');
    expect(Object.keys(files)).toEqual(expect.arrayContaining(pastPageKeys));
    expect(images).toEqual([logoKey]);
    // Nothing is said of the page's own store.
    await expect(
      withStore(({ reader }) =>
        reader.readAll({ sql: 'SELECT pageId FROM publication WHERE serial > 0', values: [] }),
      ),
    ).resolves.toEqual([]);

    const before = await readFolder('new');
    const [, again] = await publishAsJson('--to', './new');
    expect(again).toMatchObject({ result: 'unchanged', copiedCount: 0, diagnostics: [] });
    expect(await readFolder('new')).toEqual(before);
  });

  it('draws an old page from the database when it can, without the public address', async () => {
    await addPastIncident();
    await run('publish');
    const { files } = await readManifest('page');
    brokenKeys = new Set(Object.keys(files));
    const [, report] = await publishAsJson('--to', './new');

    expect(report).toMatchObject({ copiedCount: 0, missingKeys: [], diagnostics: [] });
    expect(String(await readPublished('new', `incidents/${pastId}`))).toContain(
      'Exports were late',
    );
  });

  it('never copies the page of a deleted incident', async () => {
    await addPastIncident();
    await run('publish');
    await writeDatabase(
      { sql: 'DELETE FROM incident', values: [] },
      ...describeIncidentChange('deleted', 3),
    );
    const [, report] = await publishAsJson('--to', './new');

    expect(report).toMatchObject({ missingKeys: [], diagnostics: [] });
    expect([...(await readFolder('new')).values()].join('')).not.toContain('Exports were late');
  });

  it('forgets an incident that was deleted before the server moved to the new store', async () => {
    await addPastIncident();
    await publishAsJson('--to', './new', '--allow-older');
    await writeDatabase(
      { sql: 'DELETE FROM incident', values: [] },
      ...describeIncidentChange('deleted', 3),
    );
    clock.advance(60_000);
    // The old store hears of the deletion, and the database notes that it did.
    await run('publish');
    const file = await readFile(join(folder, 'status.yml'), 'utf8');
    await writeFile(join(folder, 'status.yml'), file.replace('./page', './new'));
    await run('publish');

    expect(await readPublished('new', `incidents/${pastId}`)).toBeNull();
  });

  it('refuses an old copy of the database, and a restored one no owner has looked at', async () => {
    await copyFile(join(folder, 'status.sqlite'), join(folder, 'backup.sqlite'));
    await addPastIncident();
    await run('publish');
    await copyFile(join(folder, 'backup.sqlite'), join(folder, 'status.sqlite'));
    const [exitCode, { stderr }] = await run('publish', '--to', './new');
    expect(exitCode).toBe(ExitCode.failed);
    expect(stderr).toContain('changes that are not in this database');

    await writeDatabase({
      sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, restoredAt) VALUES ('acme', 'p', 0, 1)
  ON CONFLICT (pageId) DO UPDATE SET restoredAt = 1`,
      values: [],
    });
    const [restoredExitCode, restored] = await run('publish', '--to', './new');
    expect(restoredExitCode).toBe(ExitCode.failed);
    expect(restored.stderr).toContain('no owner has looked at it yet');
    expect((await readFolder('new')).size).toBe(0);
  });

  it('refuses when nobody can read the page of today, unless --allow-older says that a person knows', async () => {
    await addPastIncident();
    await run('publish');
    brokenKeys = new Set(['publish.json']);
    await rm(join(folder, 'page', 'publish.json'));
    const [exitCode, { stderr }] = await run('publish', '--to', './new');
    expect(exitCode).toBe(ExitCode.failed);
    expect(stderr).toContain('--allow-older');
    expect((await readFolder('new')).size).toBe(0);
    const [allowedExitCode, allowed] = await run('publish', '--to', './new', '--allow-older');
    expect(allowedExitCode).toBe(ExitCode.success);
    expect(allowed.stdout).toContain('The page is published to ./new.');
  });

  it('takes along a change that is only on record in the old store', async () => {
    await run('publish');
    const id = 'recorded0001';
    const document = {
      ...{ schemaVersion: 1, id, at: clock.now().toISOString(), generator: '1', pageId: 'acme' },
      ...{ incidentId: 'recordedinc1', action: 'openIncident' },
      fields: { name: 'Told by a laptop', state: 'investigating', message: 'It is down.' },
    };
    await mkdir(join(folder, 'page', 'emergency'), { recursive: true });
    await writeFile(join(folder, 'page', 'emergency', `${id}.json`), JSON.stringify(document));
    const [, report] = await publishAsJson('--to', './new');
    expect(report.missingKeys).toEqual([]);
    expect(String(await readPublished('new', 'index.html'))).toContain('Told by a laptop');
  });

  it('gives the number of old pages it could not copy', async () => {
    await publishAndForget();
    brokenKeys = new Set([`incidents/${pastId}`, `api/v2/incidents/${pastId}.json`]);
    const [exitCode, report] = await publishAsJson('--to', './new');

    expect(exitCode).toBe(ExitCode.success);
    expect(report.missingKeys).toEqual([`api/v2/incidents/${pastId}.json`, `incidents/${pastId}`]);
    expect(report.diagnostics).toMatchObject([{ code: 'Status/OldPagesMissing' }]);
    expect(report.diagnostics[0]?.message).toContain('2 old pages or images could not be copied');

    brokenKeys = new Set();
    expect((await publishAsJson('--to', './new'))[1]).toMatchObject({
      ...{ result: 'published', missingKeys: [], diagnostics: [] },
    });
  });

  it('publishes while the public address is down, and says what nobody can know', async () => {
    const logoKey = await publishAndForget();
    brokenKeys = new Set(['publish.json', logoKey]);
    const [exitCode, { stdout, stderr }] = await run('publish', '--to', './new');

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toContain('The page is published to ./new.');
    expect(stderr).toContain('Status/OldPagesMissing');
    expect(stderr).toContain('1 old page or image could not be copied');
    expect(stderr).toContain('The list of the published pages');
    expect(String(await readPublished('new', 'index.html'))).toContain('Acme');
  });
});

describe('stainlex status preview (F50, task 1740)', () => {
  it('writes the whole page to a folder and publishes nothing', async () => {
    const loadServerModule = vi.spyOn(await core.loadStatus(), 'loadServerModule');
    await addPastIncident();
    await run('publish');
    const published = await readFolder('page');
    await writeDatabase({ sql: "UPDATE page SET name = 'Larkmoor', revision = 3", values: [] });
    const databaseBefore = await withStore(({ reader }) =>
      reader.readAll({ sql: 'SELECT * FROM publication', values: [] }),
    );

    const [exitCode, { stdout, stderr }] = await run('preview');
    const preview = await readFolder('status-preview');

    expect([exitCode, stderr]).toEqual([ExitCode.success, '']);
    expect(stdout).toBe(
      `The page is in ${join(folder, 'status-preview')}. Nothing was published.\n`,
    );
    const isPage = (path: string): boolean => !/^(?:site|assets|\.stainlex-publish)\//.test(path);
    expect([...preview.keys()].filter(isPage)).toEqual([...published.keys()].filter(isPage));
    expect(preview.get('index.html')).toContain('Larkmoor');
    expect(await readFolder('page')).toEqual(published);
    await expect(
      withStore(({ reader }) => reader.readAll({ sql: 'SELECT * FROM publication', values: [] })),
    ).resolves.toEqual(databaseBefore);
    expect(loadServerModule).not.toHaveBeenCalled();

    await run('preview', '--out', 'second');
    expect(await readFolder('second')).toEqual(preview);
    await run('preview');
    expect(await readFolder('status-preview')).toEqual(preview);
  });

  it('shows the page before the first publish, with --format json', async () => {
    const [exitCode, { stdout }] = await run('preview', '--out', 'out', '--format', 'json');

    expect(exitCode).toBe(ExitCode.success);
    expect(JSON.parse(stdout)).toEqual({
      schemaVersion: cliResultSchemaVersion,
      folder: join(folder, 'out'),
      serial: clock.now().getTime() / 1000,
      missingKeys: [],
      diagnostics: [],
    });
    expect(await readFolder('page')).toEqual(new Map());
  });

  it.each([
    ['the folder readers get the page from', './page', 'Readers get the page from there'],
    ['a folder in it', './page/preview', 'Readers get the page from there'],
    ['the folder of status.yml', '.', 'Readers get the page from there'],
    ['a file', './status.yml', 'not a folder'],
  ])('refuses %s', async (_name, out, words) => {
    await run('publish');
    const published = await readFolder('page');
    const [exitCode, { stderr }] = await run('preview', '--out', out);

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain(words);
    expect(await readFolder('page')).toEqual(published);
  });

  it('refuses a folder with other files in it', async () => {
    await writeFile(
      join(folder, 'status.yml'),
      'publicUrl: https://status.example.com\npublishTo: s3://acme-status\n',
    );
    const [exitCode, { stderr }] = await run('preview', '--out', '.');

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('There are other files in it');
  });
});
