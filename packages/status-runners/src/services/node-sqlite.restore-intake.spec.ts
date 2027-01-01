import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  CatchUpGateService,
  EmergencyAction,
  IncidentState,
  RestoredGateService,
} from '@stainlex/status';
import {
  copyFile,
  minuteMs,
  openRequest,
  readEvent,
  say,
} from '@stainlex/status/test-support/emergency-intake-requests';
import { IntakeWorld } from '@stainlex/status/test-support/emergency-intake-world';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { type IStop, ProcessSwitch } from '@stainlex/status/test-support/process-switch';
import { readManifest } from '@stainlex/status/test-support/publish-pass-fixture';
import { requestAs } from '@stainlex/status/test-support/status-incidents-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { emergencyFaults } from '../../../status/src/constants/emergency-faults.constant.js';
import type { EmergencyFile } from '../../../status/src/interfaces/i-emergency-file.js';
import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const dayMs = 24 * 60 * minuteMs;

let folder: string;
const databases: NodeSqliteStatusDatabase[] = [];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'restore-intake-'));
});

afterEach(async () => {
  databases.splice(0).forEach((database) => {
    database.close();
  });
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Opens a database file, with the bytes of a backup or without a table. */
async function openFile(backup?: Uint8Array): Promise<NodeSqliteStatusDatabase> {
  const path = join(folder, `${String(databases.length)}.sqlite`);
  if (backup !== undefined) await writeFile(path, backup);
  const database = await NodeSqliteStatusDatabase.open(path, 'create');
  databases.push(database);
  await database.readAll({ sql: 'PRAGMA synchronous = OFF', values: [] });
  return database;
}

/** A page whose disk is lost, and the last backup of it. */
interface ILostDisk {
  world: IntakeWorld;
  backup: Uint8Array;
  /** The incidents readers must see in the end: from before the backup, after it, and written while the admin was gone. */
  incidentIds: ReadonlyArray<string | null>;
}

/** Writes an incident from a laptop in each phase of the page's life, and loses the disk before the last two are taken in. */
async function loseDisk(): Promise<ILostDisk> {
  const world = await IntakeWorld.open(await openFile());
  const known = await world.write(openRequest);
  await world.publish();
  world.wait(minuteMs);
  const backup = await world.page.database.backUp();

  const lost = await world.write(openRequest);
  world.wait(minuteMs);
  await world.publish();
  world.wait(minuteMs);
  const onPage = await world.write(openRequest);
  // The command died right after it had written its file.
  const recorded = { ...copyFile(onPage, 'recorded0001', minuteMs), incidentId: 'recordedinc1' };
  await world.putFile(recorded, recorded.id);
  world.wait(5 * minuteMs);
  const incidentIds = [known, lost, onPage, recorded].map(({ incidentId }) => incidentId);
  return { world, backup, incidentIds };
}

/** @returns whether the clock may change the page, for a server that starts now. */
function openGate({ page: { clock, store } }: IntakeWorld): () => Promise<boolean> {
  const gate = new RestoredGateService(store.reader, new CatchUpGateService(store.reader, clock));
  return () => gate.isCaughtUp('page');
}

/** Takes the mark away, as an owner does who has looked. */
async function confirm({ page }: IntakeWorld): Promise<void> {
  await page.store.outsideWrites.write([
    { sql: 'UPDATE publication SET restoredAt = NULL WHERE takenInAt IS NOT NULL', values: [] },
  ]);
}

/** Restores the backup, lets the server die at one write, and starts it again. @returns whether it died. */
async function expectWholeAfterStop(stop: IStop): Promise<boolean> {
  const { backup, incidentIds, world: lost } = await loseDisk();
  const world = await lost.restore(await openFile(backup));
  // The server starts a while after the restore.
  world.wait(minuteMs);
  const processSwitch = new ProcessSwitch(stop);
  const isCaughtUp = openGate(world);
  const place = `stopped at ${String(stop.atWrite)}`;
  try {
    await world.buildServer(processSwitch).publish();
  } catch (error) {
    if (!processSwitch.isStopped) throw error;
  }
  expect(await isCaughtUp(), place).toBe(false);

  world.wait(2 * minuteMs);
  // It never asks an owner about what was only taken in and not published yet.
  expect(await world.buildServer().publish(), place).not.toBeNull();
  const { events } = await world.readModel();
  expect(events.map(({ id }) => id).sort(), place).toEqual([...incidentIds].sort());
  expect(await world.listFileIds(), place).toEqual([]);
  const states = (await world.readEntries()).map(({ state }) => state);
  expect(new Set(states), place).toEqual(new Set(['takenIn']));

  expect(await isCaughtUp(), place).toBe(false);
  await confirm(world);
  expect(await isCaughtUp(), place).toBe(true);
  return processSwitch.isStopped;
}

describe('a restored page that catches up (F50, tasks 1742 and 1769)', () => {
  it('takes back what is public, then takes in the files, stopped after every step', async () => {
    for (const isWritten of [false, true]) {
      let atWrite = 1;
      while (await expectWholeAfterStop({ atWrite, isWritten })) atWrite += 1;
      expect(atWrite).toBeGreaterThan(12);
    }
  }, 300_000);

  it('switches the messages off of downtime that only a file has, and names it (task 1805)', async () => {
    const { backup, world: lost } = await loseDisk();
    const startMs = lost.page.clock.nowMs + dayMs;
    const file = await lost.write(openRequest);
    // A command that died before it could change the page.
    const planned: EmergencyFile = {
      ...{ ...file, id: 'plannedfile1', incidentId: 'planneddown1' },
      action: EmergencyAction.addDowntime,
      fields: {
        ...{ name: 'Router change', message: 'Planned.', componentIds: ['webhooks0001'] },
        scheduledFor: new Date(startMs).toISOString(),
        scheduledUntil: new Date(startMs + 60 * minuteMs).toISOString(),
      },
    };
    await lost.putFile(planned, planned.id);
    const world = await lost.restore(await openFile(backup));
    world.wait(minuteMs);

    await world.buildServer().publish();

    const downtime = await world.page.services.downtimes.read('page', 'planneddown1');
    expect(downtime?.steps.telling).toEqual({
      ...{ isReminding: false, isTellingStart: false, isTellingEnd: false },
    });
    const findings = await world.createCatchUp().readFindings('page');
    expect(findings?.silentDowntimes).toEqual([{ id: 'planneddown1', name: 'Router change' }]);
  });

  it('keeps the gate shut until the files are taken in, also when an owner was faster', async () => {
    const { backup, incidentIds, world: lost } = await loseDisk();
    const [knownId] = incidentIds;
    // Somebody deleted an incident after the backup, so an owner must look before anything is published.
    await lost.page.services.incidents.delete(requestAs('member', 'delete'), knownId ?? '');
    // The lost database was far ahead of the backup, by more changes than taking back makes.
    for (let count = 1; count <= 20; count += 1) {
      const description = `Version ${String(count)}`;
      const request = requestAs('member', `change${String(count)}`);
      await lost.page.services.components.change(request, 'webhooks0001', { description });
    }
    await lost.publish();
    const late = await lost.write(openRequest);
    lost.wait(minuteMs);

    const world = await lost.restore(await openFile(backup));
    world.wait(minuteMs);
    const isCaughtUp = openGate(world);
    expect(await world.buildServer().publish()).toBeNull();
    await confirm(world);
    expect(await isCaughtUp()).toBe(false);

    // The database still has the lower revision, and that is no reason to refuse it, however often the store refuses.
    const processSwitch = new ProcessSwitch({ atWrite: 4, isWritten: false });
    await expect(world.buildServer(processSwitch).publish()).rejects.toThrow();
    world.wait(2 * minuteMs);
    expect(await world.buildServer().publish()).toMatchObject({ result: 'published' });
    expect(await isCaughtUp()).toBe(true);
    const { events } = await world.readModel();
    expect(events.map(({ id }) => id)).toContain(late.incidentId);
  });

  it('never publishes an old copy by itself, however often it is edited', async () => {
    const { backup, incidentIds, world: lost } = await loseDisk();
    const copy = lost.openCopy(await openFile(backup));
    const behind = { code: 'Status/DatabaseBehind' };
    await expect(copy.buildServer().publish()).rejects.toMatchObject(behind);
    for (let count = 1; count <= 12; count += 1) {
      copy.wait(minuteMs);
      const request = requestAs('member', `edit${String(count)}`);
      await copy.page.services.components.change(request, 'webhooks0001', {
        description: `Version ${String(count)}`,
      });
      await expect(copy.buildServer().publish()).rejects.toMatchObject(behind);
    }
    // Nor when nobody can tell any more what is published.
    const { bytes } = lost.target.files.get('publish.json') ?? { bytes: new Uint8Array() };
    await lost.target.delete('publish.json');
    await expect(copy.buildServer().publish()).rejects.toMatchObject(behind);
    const headers = { contentType: 'application/json', cacheControl: '' };
    await lost.target.write('publish.json', bytes, headers);

    const restored = await copy.restore(copy.page.database);
    await restored.buildServer().publish();
    const { events } = await restored.readModel();
    expect(events.map(({ id }) => id).sort()).toEqual([...incidentIds].sort());
  });

  it('refuses to move the page from an old copy, and writes nothing to the new store', async () => {
    const { backup, world: lost } = await loseDisk();
    const copy = lost.openCopy(await openFile(backup));
    const target = new InMemoryPublishTarget(lost.page.clock);
    for (const isDryRun of [true, false]) {
      await expect(copy.moveTo(target, isDryRun)).rejects.toMatchObject({
        code: 'Status/DatabaseBehind',
      });
    }
    expect(target.files.size).toBe(0);
    // What was found stays known when the old store is gone.
    const gone = lost.target.readBytes.bind(lost.target);
    lost.target.readBytes = (): Promise<never> => Promise.reject(new Error('It is down.'));
    await expect(copy.moveTo(target, false)).rejects.toMatchObject({
      code: 'Status/DatabaseBehind',
    });
    lost.target.readBytes = gone;
  });

  it('keeps the change that publish.json names when old lines of the log go', async () => {
    const world = await IntakeWorld.open(await openFile());
    const { store, services } = world.page;
    world.wait(500 * dayMs);
    await world.publish();
    const { adminChangeMark } = await readManifest(world.target);
    // Nobody sees a draft, so the page and its publish.json stay as they are.
    await services.incidents.open(requestAs('monitor', 'draft'), {
      ...{ state: IncidentState.draft, name: 'Draft', message: 'Not public.' },
    });
    await world.publish();
    expect((await readManifest(world.target)).adminChangeMark).toBe(adminChangeMark);

    await store.outsideWrites.deleteOldChanges('page', world.page.clock.nowMs, 500);
    world.wait(minuteMs);
    expect((await world.publish()).result).toBe('unchanged');
  });

  it('checks the files that the page holds already, and goes on after one that is no change', async () => {
    const { backup, world: lost } = await loseDisk();
    const planted = 'plantedfile1';
    // No database reads a list this deep.
    await lost.putFile(`{"incidentId":${'['.repeat(2_000)}${']'.repeat(2_000)}}`, planted);
    const { site } = await readManifest(lost.target);
    const model = await lost.readModel();
    const emergencyIds = [...model.emergencyIds, planted, '../publish'];
    const body = new TextEncoder().encode(JSON.stringify({ ...model, emergencyIds }));
    await lost.target.write(`site/${site}.json`, body, {
      ...{ contentType: 'application/json', cacheControl: '' },
    });

    const world = await lost.restore(await openFile(backup));
    const catchUp = world.createCatchUp();
    await catchUp.prepare('page');
    expect(catchUp.drainReports()).toMatchObject([
      {
        code: 'Status/EmergencyTakenIn',
        message: expect.stringMatching(
          /^1 change made without .* If nobody of your team made it/,
        ) as string,
      },
    ]);
    expect(await world.buildServer().publish()).toMatchObject({ result: 'published' });
    const fault = { id: planted, state: 'conflict', reason: emergencyFaults.unreadable };
    expect((await world.readEntries()).filter(({ state }) => state === 'conflict')).toEqual([
      fault,
    ]);

    world.wait(minuteMs);
    const later = await world.write(openRequest);
    world.wait(minuteMs);
    await world.write(say(later.incidentId, 'It is over.', true));
    await world.buildServer().publish();
    const entries = await world.readEntries();
    expect(entries.filter(({ state }) => state === 'conflict')).toEqual([fault]);
    expect((await readEvent(world, later.incidentId)).resolvedAtMs).not.toBeNull();
  });

  it('refuses an old copy without the mark, also one that was restored once', async () => {
    const { backup, world: lost } = await loseDisk();
    const behind = { code: 'Status/DatabaseBehind' };
    const copied = lost.openCopy(await openFile(backup));
    await expect(copied.buildServer().publish()).rejects.toMatchObject(behind);

    const restored = await lost.restore(await openFile(backup));
    await restored.buildServer().publish();
    await confirm(restored);
    restored.wait(minuteMs);
    const olderCopy = await restored.page.database.backUp();
    await restored.write(openRequest);
    await restored.buildServer().publish();
    const old = lost.openCopy(await openFile(olderCopy));
    await expect(old.buildServer().publish()).rejects.toMatchObject(behind);
  });
});
