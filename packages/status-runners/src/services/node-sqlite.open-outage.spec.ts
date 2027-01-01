import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { ProcessSwitch } from '@stainlex/status/test-support/process-switch';
import {
  buildPass,
  changePage,
  type IPublishRig,
  openPublishRig,
  readFrontModel,
} from '@stainlex/status/test-support/publish-pass-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;

const componentId = 'webhooks0001';

let folder: string;
let database: NodeSqliteStatusDatabase;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'open-outage-'));
  database = await NodeSqliteStatusDatabase.open(join(folder, 'status.sqlite'), 'create');
});

afterEach(async () => {
  database.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Opens a published page with a component that is two days old, of which each minute of an outage can be seen, and is down since now. */
async function openOutage(): Promise<IPublishRig> {
  const rig = await openPublishRig(database, new InMemoryPublishTarget());
  const { nowMs } = rig.clock;
  await database.writeBatch([
    // Nothing else may move.
    {
      sql: "UPDATE componentStatusSpan SET status = 'operational' WHERE endedAt IS NULL",
      values: [],
    },
    { sql: 'DELETE FROM componentDay WHERE componentId = ?1', values: [componentId] },
    { sql: 'DELETE FROM componentStatusSpan WHERE componentId = ?1', values: [componentId] },
    {
      sql: `INSERT INTO componentStatusSpan (id, componentId, status, startedAt, endedAt)
  VALUES ('up', ?1, 'operational', ?2, ?3), ('down', ?1, 'major_outage', ?3, NULL)`,
      values: [componentId, nowMs - 2 * dayMs, nowMs],
    },
  ]);
  rig.clock.nowMs += 1_000;
  await buildPass(rig).publish();
  return rig;
}

/** Runs a pass of a new server a minute later. @returns the keys it wrote. */
async function publishLater(rig: IPublishRig): Promise<string[]> {
  rig.clock.nowMs += minuteMs;
  const processSwitch = new ProcessSwitch();
  await buildPass(rig, processSwitch).publish();
  return processSwitch.writtenKeys;
}

/** @returns the public uptime of the component. */
async function readPercent({ target }: IPublishRig): Promise<number> {
  const model = await readFrontModel(target);
  const component = model?.components.find(({ id }) => id === componentId);
  return component?.uptime?.uptimePercent ?? Number.NaN;
}

describe('the page while a component is down', () => {
  it('is written four times an hour and not every minute, though its uptime falls', async () => {
    const rig = await openOutage();
    const first = await readPercent(rig);
    expect(first).toBeGreaterThan(99.9);
    expect(first).toBeLessThan(100);

    let editionCount = 0;
    for (let minute = 1; minute <= 60; minute += 1) {
      const keys = await publishLater(rig);
      if (keys.includes('publish.json')) editionCount += 1;
      else expect(keys).toEqual(['live.json']);
    }

    expect(editionCount).toBe(4);
    // Of three days, one of them today, at least three quarters of an hour are lost.
    expect(await readPercent(rig)).toBeLessThan(100 - (45 / 4_320) * 100);
  });

  it('says the right uptime at once when the outage is over, and an hour later', async () => {
    const rig = await openOutage();
    const downMinutes = 37;
    for (let minute = 1; minute < downMinutes; minute += 1) await publishLater(rig);
    const endedAtMs = rig.clock.nowMs + minuteMs - 1_000;
    await changePage(rig, 'over', {
      sql: 'UPDATE componentStatusSpan SET endedAt = ?1 WHERE id = ?2',
      values: [endedAtMs, 'down'],
    });
    await database.writeBatch([
      {
        sql: `INSERT INTO componentStatusSpan (id, componentId, status, startedAt, endedAt)
  VALUES ('up again', ?1, 'operational', ?2, NULL)`,
        values: [componentId, endedAtMs],
      },
    ]);
    expect(await publishLater(rig)).toContain('publish.json');

    const exact = Math.floor((1 - downMinutes / 4_320) * 10_000) / 100;
    expect(await readPercent(rig)).toBe(exact);
    for (let minute = 1; minute <= 60; minute += 1) {
      expect(await publishLater(rig)).toEqual(['live.json']);
    }
    expect(await readPercent(rig)).toBe(exact);
  });
});
