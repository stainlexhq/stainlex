import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ComponentStatus,
  EmergencyAction,
  type IImportedComponent,
  type IKeptRow,
  ImportedRowKind,
} from '@stainlex/status';
import { minuteMs } from '@stainlex/status/test-support/emergency-intake-requests';
import { IntakeWorld } from '@stainlex/status/test-support/emergency-intake-world';
import { requestAs } from '@stainlex/status/test-support/status-incidents-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const dayMs = 24 * 60 * minuteMs;
const componentId = 'imported0001';

let folder: string;
let world: IntakeWorld;
let changeCount = 0;
const databases: NodeSqliteStatusDatabase[] = [];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'import-edited-'));
  world = await IntakeWorld.open(await openFile());
  await bringOver(world);
  await world.publish();
  world.wait(minuteMs);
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

function nextRequest(kind: 'member' | 'import' | 'token' = 'import'): ReturnType<typeof requestAs> {
  changeCount += 1;
  return requestAs(kind, `import edited ${String(changeCount)}`);
}

/** Imports one component, and the day on which the first import was made once it is over. @returns what stays. */
async function bringOver(
  { page }: IntakeWorld,
  parts: Partial<IImportedComponent> = {},
): Promise<readonly IKeptRow[]> {
  const { componentDayImports, componentImports } = page.services;
  const kept = await componentImports.writeComponents(nextRequest(), [
    {
      ...{ id: componentId, name: 'Imported', description: null, position: 9, groupId: null },
      ...{ createdAtMs: 1, updatedAtMs: 1, startDate: null, ownStatusSinceMs: 1 },
      ...{ ownStatus: ComponentStatus.operational, isUptimeShown: true },
      ...{ isShownOnlyWhenDegraded: false, ...parts },
    },
  ]);
  const day = { componentId, day: firstDay, majorSeconds: 0, partialSeconds: 0 };
  return [...kept, ...(await componentDayImports.write(nextRequest(), [day]))];
}

/** The day of the first import: `openAdminPage` starts its clock on it. */
let firstDay = '';
beforeEach(() => {
  firstDay = new Date(world.page.clock.nowMs).toISOString().slice(0, 10);
});

async function readName({ page }: IntakeWorld): Promise<string | undefined> {
  const components = await page.services.components.list('page');
  return components.find(({ id }) => id === componentId)?.name;
}

/** Imports again two days later, when Statuspage has another name. */
async function expectKept(after: IntakeWorld, name: string, isDown: boolean): Promise<void> {
  world.wait(2 * dayMs);
  const kept = await bringOver(after, { name: 'Renamed there' });
  expect(await readName(after)).toBe(name);
  expect(kept.some(({ kind }) => kind === ImportedRowKind.component)).toBe(
    name !== 'Renamed there',
  );
  expect(kept.some(({ day }) => day === firstDay)).toBe(isDown);
}

describe('an import after an edit through another door (F50, task 1807)', () => {
  it('keeps what a command changed through the admin', async () => {
    const { components } = world.page.services;
    const { majorOutage, operational } = ComponentStatus;
    await components.change(nextRequest('token'), componentId, { name: 'By a command' });
    await components.change(nextRequest('token'), componentId, { ownStatus: majorOutage });
    world.wait(minuteMs);
    await components.change(nextRequest('token'), componentId, { ownStatus: operational });

    await expectKept(world, 'By a command', true);
  });

  it('keeps an outage that a command recorded without the admin', async () => {
    for (const status of [ComponentStatus.majorOutage, ComponentStatus.operational]) {
      await world.write({
        change: { action: EmergencyAction.setComponent, fields: { componentId, status } },
        incidentId: null,
      });
      world.wait(minuteMs);
    }
    await world.publish();

    // Only a status can be set in this way, so the name is still that of Statuspage.
    await expectKept(world, 'Renamed there', true);
  });

  it('keeps an edit from after the backup that a restore took back from the public page', async () => {
    const backup = await world.page.database.backUp();
    world.wait(minuteMs);
    const { components } = world.page.services;
    const { majorOutage } = ComponentStatus;
    await components.change(nextRequest('member'), componentId, { name: 'After the backup' });
    await components.change(nextRequest('member'), componentId, { ownStatus: majorOutage });
    await world.publish();
    world.wait(minuteMs);

    // A restore takes back what is still so. An outage by hand that was over is not in what readers get.
    const restored = await world.restore(await openFile(backup));
    expect(await restored.buildServer().publish()).not.toBeNull();

    await expectKept(restored, 'After the backup', true);
  });
});
