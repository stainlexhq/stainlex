import { expect, it } from 'vitest';

import { emergencyLimits } from '../constants/emergency-limits.constant.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import {
  copyFile,
  minuteMs,
  type OpenDatabase,
  openRequest,
  say,
} from './emergency-intake-requests.spec-support.js';
import { IntakeWorld } from './emergency-intake-world.spec-support.js';

const dayMs = 24 * 60 * minuteMs;

/** Reads why each file waits, by its id. */
async function readReasons(world: IntakeWorld): Promise<ReadonlyMap<string, string>> {
  const conflicts = await world.page.services.emergencyConflicts.list();
  return new Map(conflicts.map(({ id, reason }) => [id, reason]));
}

/** How often the files of `emergency/` were tried. */
interface ITryCount {
  count: number;
}

/** Counts from now on how often the admin tries to take files in. */
function countTries({ page: { database } }: IntakeWorld): ITryCount {
  const tries = { count: 0 };
  const readAll = database.readAll.bind(database);
  database.readAll = <TRow>(statement: IStatusStatement): Promise<TRow[]> => {
    tries.count += Number(statement.sql.includes('emergencyEntry WHERE id IN'));
    return readAll<TRow>(statement);
  };
  return tries;
}

/**
 * Defines the tests of files that do not count: whoever holds the store's key can put anything there.
 *
 * @param openDatabase - opens a new database.
 */
export function defineLimitTests(openDatabase: OpenDatabase): void {
  defineDateTests(openDatabase);
  defineSlowClockTests(openDatabase);
  defineForeignFileTests(openDatabase);
  defineRetryTests(openDatabase);
}

/** Files dated far ahead. */
function defineDateTests(openDatabase: OpenDatabase): void {
  it('lets a file that is dated far ahead stop nobody', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const file = await world.write(openRequest);
    const at = '2100-01-01T00:00:00.000Z';
    await world.putFile({ ...copyFile(file, 'farfuture001', 0), at }, 'farfuture001');
    const soon = copyFile(
      { ...file, incidentId: 'tomorrowinc1' },
      'tomorrow0001',
      dayMs - minuteMs,
    );
    await world.putFile(soon, soon.id);

    const next = await world.write(say(file.incidentId, 'Still looking.'));
    expect(Date.parse(next.at)).toBeLessThan(world.page.clock.nowMs + dayMs + minuteMs);
    await world.publish();
    expect([...(await readReasons(world))]).toEqual([
      ['farfuture001', expect.stringContaining('dated more than a day ahead')],
    ]);
    expect(await world.listFileIds()).toEqual(['farfuture001']);
  });

  it('takes a change off the record when the clock of the machine is more than a day ahead', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const before = [...world.target.files.keys()];
    await expect(world.write(openRequest, 2 * dayMs)).rejects.toMatchObject({
      refusal: ChangeRefusal.clockAhead,
    });
    expect([...world.target.files.keys()]).toEqual(before);
    await world.write(openRequest, dayMs - minuteMs);
  });

  it('leaves a change dated far ahead to a person, also when its time has come', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const at = new Date(world.page.clock.nowMs + 2 * dayMs).toISOString();
    const file = { ...(await world.write(openRequest)), id: 'daysahead001', at };
    await world.putFile({ ...file, incidentId: 'aheadinciden' }, file.id);
    await world.publish();
    world.wait(3 * dayMs);
    expect((await world.createLaptop().publish()).waitingFileIds).toEqual([file.id]);
    await world.publish();
    const ids = (await world.readModel()).events.map(({ id }) => id);
    expect(ids).not.toContain('aheadinciden');
    expect((await world.readEntries()).find(({ id }) => id === file.id)?.state).toBe('conflict');
  });
}

/** Clocks that are behind, and what tells that they are. */
function defineSlowClockTests(openDatabase: OpenDatabase): void {
  it('minds the time of no file that is not from stainlex', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    await world.target.write('robots.txt', new Uint8Array([1]), {
      ...{ contentType: 'text/plain', cacheControl: '' },
    });
    const foreign = world.target.files.get('robots.txt');
    if (foreign === undefined) throw new Error('The file was written.');
    foreign.modifiedAt = new Date(world.page.clock.nowMs + 3 * dayMs);
    await expect(world.write(openRequest)).resolves.toBeDefined();
  });

  it('refuses to write from a machine whose clock is more than a day behind', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const before = await world.listFileIds();
    await expect(world.write(openRequest, -dayMs - 2 * minuteMs)).rejects.toMatchObject({
      refusal: ChangeRefusal.clockBehind,
    });
    expect(await world.listFileIds()).toEqual(before);
    await world.write(openRequest, -dayMs + 2 * minuteMs);
  });
}

/** Files of another page, too large ones, and those of other programs. */
function defineForeignFileTests(openDatabase: OpenDatabase): void {
  it('takes nothing in that is about another page', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const file = await world.write(openRequest);
    const other = {
      ...copyFile(file, 'otherpage001', 1),
      pageId: 'another',
      incidentId: 'otherpageinc',
    };
    await world.putFile(other, other.id);
    const { waitingFileIds } = await world.createLaptop().publish();
    expect(waitingFileIds).toEqual(['otherpage001']);
    await world.publish();
    expect((await world.readModel()).events).toHaveLength(1);
    expect((await readReasons(world)).get('otherpage001')).toBe('it is about another page.');
  });

  it('does not read a file that is too large, and leaves the largest valid one enough room', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    await world.putFile('x'.repeat(emergencyLimits.maximumBytes + 1), 'toolarge0001');
    // A control character takes six bytes in JSON.
    const message = '\u0001'.repeat(25_000);
    const components = Array.from({ length: 1100 }, (_, place) => ({
      ...{ id: String(place).padStart(12, '0'), status: 'under_maintenance' },
    }));
    const largest = JSON.stringify({
      action: EmergencyAction.addUpdate,
      fields: { message, components },
    });
    expect(new TextEncoder().encode(largest).byteLength).toBeLessThan(
      emergencyLimits.maximumBytes - 20_000,
    );

    world.target.calls.splice(0);
    await world.createLaptop().publish();
    await world.publish();
    const readKeys = world.target.calls.filter(({ operation }) => operation === 'read');
    expect(readKeys.map(({ key }) => key)).not.toContain('emergency/toolarge0001.json');
    expect((await readReasons(world)).get('toolarge0001')).toContain('larger than 256 KB');
  });

  it('leaves files alone whose name is not one of ours, and counts them', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const strays = ['copy.of.file', 'sub/nested', 'a'.repeat(120), 'UPPERCASE001'];
    for (const id of strays) await world.putFile('nonsense', id);
    await world.publish();
    world.wait(3 * dayMs);
    await world.publish();
    expect((await world.listFileIds()).sort()).toEqual([...strays].sort());
    expect(await world.readEntries()).toEqual([]);
    const { reader } = world.page.store;
    const sql = 'SELECT strayFileCount FROM publication';
    expect(await reader.readAll({ sql, values: [] })).toEqual([{ strayFileCount: 4 }]);
  });
}

/** When a file in conflict is tried again. */
function defineRetryTests(openDatabase: OpenDatabase): void {
  it('tries a conflict again only when the page has changed or a file has come', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const opened = await world.write(openRequest);
    const update = await world.write(say(opened.incidentId, 'Still looking.'));
    // The file that opened the incident is late, so what is said of it waits.
    await world.target.delete(`emergency/${opened.id}.json`);
    const pass = world.buildPass();
    await pass.publish();
    expect((await readReasons(world)).get(update.id)).toContain('the incident does not exist');

    const tries = countTries(world);
    await pass.publish();
    expect(tries.count).toBe(0);
    await world.putFile(opened, opened.id);
    await pass.publish();
    expect(tries.count).toBe(1);
    expect((await world.readEntries()).map(({ state }) => state)).toEqual(['takenIn', 'takenIn']);
  });
}
