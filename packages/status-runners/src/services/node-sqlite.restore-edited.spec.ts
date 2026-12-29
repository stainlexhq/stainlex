import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ChangeActorKind, IncidentState } from '@stainlex/status';
import { minuteMs } from '@stainlex/status/test-support/emergency-intake-requests';
import { IntakeWorld } from '@stainlex/status/test-support/emergency-intake-world';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { readManifest } from '@stainlex/status/test-support/publish-pass-fixture';
import { requestAs } from '@stainlex/status/test-support/status-incidents-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const behind = { code: 'Status/DatabaseBehind' };
const clientKey = 'order-4711/customer@example.com';

let folder: string;
let world: IntakeWorld;
let changeCount = 0;
const databases: NodeSqliteStatusDatabase[] = [];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'restore-edited-'));
  world = await IntakeWorld.open(await openFile());
});

afterEach(async () => {
  databases.splice(0).forEach((database) => {
    database.close();
  });
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

async function openFile(backup?: Uint8Array): Promise<NodeSqliteStatusDatabase> {
  const path = join(folder, `${String(databases.length)}.sqlite`);
  if (backup !== undefined) await writeFile(path, backup);
  const database = await NodeSqliteStatusDatabase.open(path, 'create');
  databases.push(database);
  await database.readAll({ sql: 'PRAGMA synchronous = OFF', values: [] });
  return database;
}

/** Takes a backup of a page. A minute later somebody goes on. */
async function backUp({ page }: IntakeWorld): Promise<Uint8Array> {
  const backup = await page.database.backUp();
  world.wait(minuteMs);
  return backup;
}

/** Puts an old copy in place by hand, and lets its server find out. */
async function openOldCopy(backup: Uint8Array): Promise<IntakeWorld> {
  const copy = world.openCopy(await openFile(backup));
  await expect(copy.buildServer().publish()).rejects.toMatchObject(behind);
  world.wait(minuteMs);
  return copy;
}

/** Runs `status restore` on the file that is in place. */
async function restoreInPlace(copy: IntakeWorld): Promise<IntakeWorld> {
  world.wait(minuteMs);
  const restored = await copy.restore(copy.page.database);
  world.wait(minuteMs);
  return restored;
}

function nextRequest(): ReturnType<typeof requestAs> {
  changeCount += 1;
  return requestAs('member', `edited ${String(changeCount)}`);
}

async function openIncident({ page }: IntakeWorld, id: string): Promise<void> {
  const opening = { id, name: id, state: IncidentState.investigating };
  await page.services.incidents.open(nextRequest(), { ...opening, message: `Words of ${id}` });
}

async function describeComponent({ page }: IntakeWorld, description: string): Promise<void> {
  await page.services.components.change(nextRequest(), 'webhooks0001', { description });
}

async function listPublicIds(): Promise<string[]> {
  return (await world.readModel()).events.map(({ id }) => id);
}

/** Asks what Home shows an owner. */
async function readFindings(restored: IntakeWorld): Promise<object | null> {
  return restored.createCatchUp().readFindings('page');
}

/** Takes the mark away, as an owner does who has looked. */
async function confirm({ page }: IntakeWorld): Promise<void> {
  await page.store.outsideWrites.write([
    { sql: 'UPDATE publication SET restoredAt = NULL WHERE takenInAt IS NOT NULL', values: [] },
  ]);
}

describe('an old copy of the database that somebody has edited (F50, tasks 1742 and 1769)', () => {
  it('publishes no text of a client, and knows no change by one', async () => {
    const backup = await backUp(world);
    await openIncident(world, 'newerinciden');
    const byClient = requestAs(ChangeActorKind.token, clientKey);
    const change = { description: 'By the API' };
    await world.page.services.components.change(byClient, 'webhooks0001', change);
    await world.publish();
    const publicFiles = [...world.target.files].map(
      ([key, { bytes }]) => key + new TextDecoder().decode(bytes),
    );
    expect(publicFiles.filter((text) => text.includes('order-4711'))).toEqual([]);

    const copy = await openOldCopy(backup);
    await copy.page.services.components.change(byClient, 'webhooks0001', change);
    await expect(copy.buildServer().publish()).rejects.toMatchObject(behind);
    expect(await listPublicIds()).toContain('newerinciden');
  });

  it('takes the settings back however often the copy was edited, and shows its owner what was written there', async () => {
    const backup = await backUp(world);
    const { pageSettings } = world.page.services;
    await pageSettings.change(nextRequest(), { headline: 'New headline' });
    await world.publish();
    const copy = await openOldCopy(backup);
    for (let count = 1; count <= 6; count += 1) await describeComponent(copy, `V${String(count)}`);
    await copy.page.services.pageSettings.change(nextRequest(), { headline: 'Of the copy' });

    const restored = await restoreInPlace(copy);
    expect(await restored.buildServer().publish()).not.toBeNull();
    const { components, page } = await world.readModel();
    expect(page.headline).toBe('New headline');
    expect(components[1]?.description).not.toBe('V6');
    // Also after the page was published, until the owner has looked.
    expect(await readFindings(restored)).toMatchObject({
      ownChanges: [1, 2, 3, 4, 5, 6]
        .map((count) => ({ texts: [`V${String(count)}`] }))
        .concat([{ texts: ['Of the copy'] }]),
    });
  });

  it('shows no deleted incident again without a question, nor an incident of the copy', async () => {
    await openIncident(world, 'privateincid');
    await openIncident(world, 'knownincide1');
    await world.publish();
    const backup = await backUp(world);
    await world.page.services.incidents.delete(nextRequest(), 'privateincid');
    await world.page.services.incidents.update(nextRequest(), 'knownincide1', { message: 'New.' });
    await world.publish();
    const copy = await openOldCopy(backup);
    const { incidents } = copy.page.services;
    await incidents.update(nextRequest(), 'privateincid', { message: 'More.' });
    await incidents.update(nextRequest(), 'knownincide1', { message: 'Only in the copy.' });
    await openIncident(copy, 'copyincident');

    const restored = await restoreInPlace(copy);
    expect(await restored.buildServer().publish()).toBeNull();
    const findings = await readFindings(restored);
    expect(findings).toMatchObject({
      incidents: expect.arrayContaining([
        expect.objectContaining({ id: 'privateincid' }),
        expect.objectContaining({ id: 'copyincident' }),
      ]) as object,
    });
    expect(JSON.stringify(findings)).toContain('Only in the copy.');
    expect(await listPublicIds()).toEqual(['knownincide1']);

    await restored.page.services.incidents.delete(nextRequest(), 'privateincid');
    await confirm(restored);
    await restored.buildServer().publish();
    expect((await listPublicIds()).sort()).toEqual(['copyincident', 'knownincide1']);
    const known = (await world.readModel()).events.find(({ id }) => id === 'knownincide1');
    expect(known?.updates.map(({ text }) => text).sort()).toEqual([
      ...['New.', 'Words of knownincide1'],
    ]);
  });

  it('asks also about an incident that only the old pages have, when the copy changed or deleted it', async () => {
    const { incidents } = world.page.services;
    for (const id of ['oldincident1', 'oldincident2']) {
      await openIncident(world, id);
      await incidents.update(nextRequest(), id, {
        state: IncidentState.resolved,
        message: 'Over.',
      });
    }
    await world.publish();
    world.wait(100 * 24 * 60 * minuteMs);
    await world.page.database.writeBatch([
      {
        sql: `WITH RECURSIVE number (n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM number WHERE n < 60)
  INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt, publishedAt, resolvedAt)
  SELECT printf('newer%07d', n), 'page', 'incident', 'resolved', 'Newer', 'none', 'person', ?1, ?1, ?1, ?1, ?1 FROM number`,
        values: [world.page.clock.nowMs],
      },
    ]);
    await world.publish();
    expect(await listPublicIds()).not.toContain('oldincident1');
    const backup = await backUp(world);
    await describeComponent(world, 'After the backup');
    await world.publish();
    const untouched = await world.restore(await openFile(backup));
    await untouched.createCatchUp().prepare('page');
    expect(await readFindings(untouched)).toMatchObject({ incidents: [], unknownPageCount: 0 });

    const copy = await openOldCopy(backup);
    const { incidents: copied } = copy.page.services;
    await copied.change(nextRequest(), 'oldincident1', { name: 'Named by the copy' });
    await copied.delete(nextRequest(), 'oldincident2');
    const restored = await restoreInPlace(copy);
    expect(await restored.buildServer().publish()).toBeNull();
    expect(await readFindings(restored)).toMatchObject({
      incidents: [{ id: 'oldincident1' }],
      unknownPageCount: 1,
    });
  });

  it('keeps deleted what was deleted and not published yet when the disk was lost', async () => {
    await openIncident(world, 'privateincid');
    await world.publish();
    await world.page.services.incidents.delete(nextRequest(), 'privateincid');
    const restored = await world.restore(await openFile(await backUp(world)));
    await restored.buildServer().publish();
    expect(await listPublicIds()).toEqual([]);
  });

  it('refuses a copy that was made while a restore waited for its owner', async () => {
    await openIncident(world, 'knownincide1');
    await world.publish();
    // Of a page that was the same as its backup, and of one that was not.
    for (const isUnchanged of [true, false]) {
      const backup = await backUp(world);
      if (!isUnchanged) await describeComponent(world, 'After the backup');
      await world.publish();
      const restored = await world.restore(await openFile(backup));
      const beforePass = await backUp(restored);
      await restored.buildServer().publish();
      const afterPass = await backUp(restored);
      await confirm(restored);
      const message = `Newer words ${String(isUnchanged)}`;
      await restored.page.services.incidents.update(nextRequest(), 'knownincide1', { message });
      await restored.buildServer().publish();
      await openOldCopy(afterPass);
      expect(JSON.stringify(await world.readModel())).toContain(message);
      // One that has not taken anything back yet does it now.
      const late = world.openCopy(await openFile(beforePass));
      await late.buildServer().publish();
      expect(JSON.stringify(await world.readModel())).toContain(message);
      world = late;
      await confirm(world);
    }
  });

  it('moves nowhere from a copy when nobody can read the page, unless a person says so', async () => {
    const backup = await backUp(world);
    await openIncident(world, 'newerinciden');
    await world.publish();
    const copy = world.openCopy(await openFile(backup));
    const target = new InMemoryPublishTarget(world.page.clock);
    const readBytes = world.target.readBytes.bind(world.target);
    world.target.readBytes = (): Promise<never> => Promise.reject(new Error('It is down.'));
    await expect(copy.moveTo(target, false)).rejects.toMatchObject({
      ...behind,
      message: expect.stringContaining('--allow-older') as string,
    });
    expect(target.files.size).toBe(0);
    expect(await copy.moveTo(target, false, true)).toMatchObject({ result: 'published' });
    // Whoever says so still cannot publish what is known to be old.
    world.target.readBytes = readBytes;
    await expect(copy.moveTo(target, false, true)).rejects.toMatchObject(behind);
  });

  it('names each change by a mark of its own', async () => {
    await describeComponent(world, 'One');
    await world.publish();
    const { adminChangeMark: one } = await readManifest(world.target);
    await describeComponent(world, 'Two');
    await world.publish();
    const { adminChangeMark: two } = await readManifest(world.target);
    expect(one).toMatch(/^[a-z0-9]{12}$/);
    expect(two).not.toBe(one);
  });
});
