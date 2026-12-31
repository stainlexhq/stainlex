import { readFile } from 'node:fs/promises';

import { DatabaseUnusableException, type ISchemaStep, SchemaStepService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from '../../../status-runners/src/services/node-sqlite.status-database.js';
import { type IWorkingServer, TickWorld, until } from '../test-support/tick-world.spec-support.js';
import type { IUpgradedDatabase } from '../interfaces/i-upgraded-database.js';
import { UpgradeService } from './upgrade.service.js';

/** What the next release does to the database. */
const goodStep: ISchemaStep = {
  version: 5,
  lastReleaseBefore: '0.9.4',
  statements: ["UPDATE page SET name = 'Upgraded'", 'CREATE TABLE addedByStep5 (id TEXT)'],
};

/** The same, and then something that cannot be done. */
const badStep: ISchemaStep = {
  ...goodStep,
  statements: [...goodStep.statements, 'CREATE TABLE component (id TEXT)'],
};

let world: TickWorld;

beforeEach(async () => {
  world = await TickWorld.open();
});

afterEach(() => world.access.close());

/** Builds the upgrade to a release with one more step than this one. */
function buildUpgrade(
  step: ISchemaStep,
  parts: Partial<IUpgradedDatabase> = {},
  reportFailure: (line: string) => void = () => undefined,
): UpgradeService {
  const { clock, server } = world.access;
  const database: IUpgradedDatabase = {
    keepCopyOfSchema: () => server.database.keepCopyOfSchema(),
    clearDeletedOnce: () => server.database.clearDeletedOnce(),
    ...parts,
  };
  const steps = new SchemaStepService(server.database, clock, [step]);
  return new UpgradeService(steps, database, reportFailure);
}

/** @returns the page's name, and how far the schema has come. */
function readPage(database: NodeSqliteStatusDatabase): Promise<unknown[]> {
  return database.readAll({
    sql: 'SELECT name, (SELECT MAX(version) FROM schemaStep) AS version FROM page',
    values: [],
  });
}

/** Publishes the page with a server of the release that is running, and stops the server. */
async function publish({ loop }: IWorkingServer): Promise<void> {
  loop.start();
  await until(() => world.isPublished());
  await loop.stop();
}

describe('UpgradeService (F50, task 1770)', () => {
  it('backs up before a schema step', async () => {
    let copyPath = '';
    const upgrade = buildUpgrade(goodStep, {
      keepCopyOfSchema: async () => {
        copyPath = await world.access.server.database.keepCopyOfSchema();
        return copyPath;
      },
    });

    await upgrade.upgrade();

    expect(await readPage(world.access.server.database)).toEqual([
      { name: 'Upgraded', version: 5 },
    ]);
    const copy = await NodeSqliteStatusDatabase.open(copyPath);
    try {
      expect(await readPage(copy)).toEqual([{ name: 'Larkmoor', version: 4 }]);
    } finally {
      copy.close();
    }
  });

  it('clears what was deleted after the copy and before the step', async () => {
    const calls: string[] = [];
    const note = async (call: string): Promise<string> => {
      const [page] = await readPage(world.access.server.database);
      calls.push(`${call} ${JSON.stringify(page)}`);
      return '';
    };
    const parts: IUpgradedDatabase = {
      keepCopyOfSchema: (): Promise<string> => note('copy'),
      clearDeletedOnce: async (): Promise<void> => void (await note('clear')),
    };

    await buildUpgrade(goodStep, parts).upgrade();

    const before = '{"name":"Larkmoor","version":4}';
    expect(calls).toEqual([`copy ${before}`, `clear ${before}`]);
  });

  it('makes no copy when there is no step to take, and clears what was deleted', async () => {
    const { clock, server } = world.access;
    let clearCount = 0;
    const upgrade = new UpgradeService(
      new SchemaStepService(server.database, clock),
      {
        keepCopyOfSchema: (): Promise<string> => Promise.reject(new Error('A copy was made.')),
        clearDeletedOnce: (): Promise<void> => Promise.resolve(void (clearCount += 1)),
      },
      () => undefined,
    );

    await expect(upgrade.upgrade()).resolves.toBeUndefined();
    expect(clearCount).toBe(1);
  });

  it('goes on, and says so, when there is no room to clear what was deleted', async () => {
    const lines: string[] = [];
    const noRoom = new DatabaseUnusableException('status.sqlite', 'its disk is full');
    const clearDeletedOnce = (): Promise<void> => Promise.reject(noRoom);

    await buildUpgrade(goodStep, { clearDeletedOnce }, (line) => void lines.push(line)).upgrade();

    expect(await readPage(world.access.server.database)).toEqual([
      { name: 'Upgraded', version: 5 },
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('can still be read in the database file');
    expect(lines[0]).toContain('its disk is full');
  });

  it('takes no step without a copy', async () => {
    const noRoom = new Error('no room');

    const upgrade = buildUpgrade(goodStep, { keepCopyOfSchema: () => Promise.reject(noRoom) });
    await expect(upgrade.upgrade()).rejects.toBe(noRoom);

    expect(await readPage(world.access.server.database)).toEqual([
      { name: 'Larkmoor', version: 4 },
    ]);
  });

  it('leaves the page alone when a step fails', async () => {
    const working = await world.buildServer();
    await publish(working);
    const { target } = working;
    const publicBefore = new Map(target.files);
    const callCount = target.calls.length;

    const failure: unknown = await buildUpgrade(badStep)
      .upgrade()
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: 'Status/SchemaStepFailed', exitCode: 1 });
    const message = String(failure);
    expect(message).toContain('Return to stainlex 0.9.4, which runs on the database as it is.');
    expect(message).toContain('Readers still get the page as it was.');
    const copyPath = /at (\S+status\.sqlite\.schema-4)\./.exec(message)?.[1] ?? '';
    expect((await readFile(copyPath)).subarray(0, 15).toString()).toBe('SQLite format 3');
    expect(target.calls).toHaveLength(callCount);
    expect(target.files).toEqual(publicBefore);

    // The release before goes on where it was: on the database, and on the page.
    expect(await readPage(world.access.server.database)).toEqual([
      { name: 'Larkmoor', version: 4 },
    ]);
    await world.renameComponent('After the way back');
    await publish(await world.buildServer());
    expect(world.readFrontPage()).toContain('After the way back');
  });
});
