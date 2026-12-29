import { expect, it } from 'vitest';

import { PublishResult } from '../enums/publish-result.enum.js';
import { CatchUpGateService } from '../services/catch-up-gate.service.js';
import { resolvePublishHeaders } from '../services/publish-headers.function.js';
import {
  copyFile,
  minuteMs,
  openRequest,
  readEvent,
  type OpenDatabase,
} from './emergency-intake-requests.spec-support.js';
import { IntakeWorld } from './emergency-intake-world.spec-support.js';
import {
  InMemoryPublishTarget,
  PublishTargetFault,
} from './in-memory-publish-target.spec-support.js';
import { readFiles, readManifest, toBody } from './publish-pass-fixture.spec-support.js';
import { readEverything } from './status-store-fixture.spec-support.js';

/** Opens a page whose `publish.json` names a change that the database does not have. */
async function openBehind(openDatabase: OpenDatabase): Promise<IntakeWorld> {
  const world = await IntakeWorld.open(await openDatabase());
  await world.write(openRequest);
  const manifest = {
    ...(await readManifest(world.target)),
    adminChangeMark: 'later0000001',
  };
  const headers = resolvePublishHeaders('publish.json');
  await world.target.write('publish.json', toBody(JSON.stringify(manifest)), headers);
  return world;
}

/**
 * Defines the test of a page that moves to another store.
 *
 * @param openDatabase - opens a new database.
 */
export function defineMoveTest(openDatabase: OpenDatabase): void {
  it('takes the changes along when the page moves to another store', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const onPage = await world.write(openRequest);
    const target = new InMemoryPublishTarget(world.page.clock);
    // Somebody has written to the new store already.
    const written = copyFile({ ...onPage, incidentId: 'movedalready' }, 'movedfile001', 1);
    await world.putFile(written, written.id, target);

    const everything = await readEverything(world.page.store);
    await world.moveTo(target, true);
    expect(await target.list('')).toHaveLength(1);
    expect(await readEverything(world.page.store)).toEqual(everything);

    const { diagnostics, missingKeys } = await world.moveTo(target, false);
    expect(missingKeys).toEqual([]);
    expect(diagnostics.map(({ code }) => code)).toEqual(['Status/EmergencyTakenIn']);
    const { events } = await world.readModel(target);
    expect(events.map(({ id }) => id)).toContain('movedalready');
    expect(events).toContainEqual(await readEvent(world, onPage.incidentId));
  });

  it('takes along what is only on record in the old store, or says where to look', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const onPage = await world.write(openRequest);
    const recorded = copyFile({ ...onPage, incidentId: 'recordedinc1' }, 'recorded0001', minuteMs);
    await world.putFile(recorded, recorded.id);
    const target = new InMemoryPublishTarget(world.page.clock);
    await world.moveTo(target, false);
    const { events } = await world.readModel(target);
    expect(events).toContainEqual(expect.objectContaining({ id: 'recordedinc1' }));

    world.target.list = (): Promise<never> =>
      Promise.reject(new Error('The key is of another store.'));
    const other = new InMemoryPublishTarget(world.page.clock);
    const { diagnostics } = await world.moveTo(other, false);
    expect(diagnostics.map(({ code }) => code)).toEqual(['Status/OldPagesMissing']);
    expect(diagnostics[0]?.message).toContain('s3://larkmoor-page could not be opened');
    expect(diagnostics[0]?.message).toContain('look into its folder emergency/');
  });
}

/**
 * Defines the tests of the gate, and of an old database.
 *
 * @param openDatabase - opens a new database.
 */
export function defineStandingTests(openDatabase: OpenDatabase): void {
  it('closes the gate five minutes after the last good read', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const { clock, store } = world.page;
    const gate = new CatchUpGateService(store.reader, clock);
    // The last read was before this start.
    expect(await gate.isCaughtUp('page')).toBe(false);
    await world.publish();
    expect(await gate.isCaughtUp('page')).toBe(true);
    world.wait(5 * minuteMs);
    expect(await gate.isCaughtUp('page')).toBe(true);
    world.wait(1);
    expect(await gate.isCaughtUp('page')).toBe(false);
  });

  it('keeps the gate shut while the store cannot be read, and for a time that is still to come', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const { clock, store } = world.page;
    const gate = new CatchUpGateService(store.reader, clock);
    world.target.fault = PublishTargetFault.refuseAll;
    await expect(world.publish()).rejects.toMatchObject({ code: 'Status/PublishFailed' });
    expect(await gate.isCaughtUp('page')).toBe(false);

    // One that takes no writes can be read all the same.
    world.target.fault = PublishTargetFault.refuseChanges;
    await expect(world.publish()).rejects.toMatchObject({ code: 'Status/PublishFailed' });
    expect(await gate.isCaughtUp('page')).toBe(true);
    expect(await gate.isCaughtUp('another')).toBe(false);
    world.wait(-1);
    expect(await gate.isCaughtUp('page')).toBe(false);
  });

  it('publishes nothing when the database is behind the page', async () => {
    const world = await openBehind(openDatabase);
    const before = await readFiles(world.target);
    await expect(world.publish()).rejects.toMatchObject({ code: 'Status/DatabaseBehind' });
    expect(await readFiles(world.target)).toEqual(before);
    expect(await world.readEntries()).toEqual([]);

    // `status restore` takes back what this edition has, and then the database may publish over it.
    await world.page.store.outsideWrites.write([
      { sql: "UPDATE publication SET takenBackChangeMark = 'later0000001'", values: [] },
    ]);
    expect((await world.publish()).result).toBe(PublishResult.published);
    expect((await readManifest(world.target)).adminChangeMark).not.toBe('later0000001');
  });
}
