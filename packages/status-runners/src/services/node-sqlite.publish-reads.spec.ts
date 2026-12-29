import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type IStatusStatement, PublishResult } from '@stainlex/status';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import {
  buildPass,
  changeIncident,
  changePage,
  type IPublishRig,
  openPublishRig,
  readFrontModel,
  readManifest,
} from '@stainlex/status/test-support/publish-pass-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const minuteMs = 60_000;
const openId = 'outage000001';

let folder: string;
let database: NodeSqliteStatusDatabase;
let target: InMemoryPublishTarget;
let rig: IPublishRig;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'publish-reads-'));
  database = await NodeSqliteStatusDatabase.open(join(folder, 'status.sqlite'), 'create');
  target = new InMemoryPublishTarget({ now: (): Date => rig.clock.now() });
  rig = await openPublishRig(database, target);
  await buildPass(rig).publish();
});

afterEach(async () => {
  database.close();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** @returns the page, where something happens once, right before the first query that passes. */
function interruptRead(
  isMoment: (statement: IStatusStatement) => boolean,
  happen: () => Promise<void>,
): IPublishRig {
  let hasHappened = false;
  return {
    ...rig,
    database: {
      readAll: async <TRow>(statement: IStatusStatement): Promise<TRow[]> => {
        if (!hasHappened && isMoment(statement)) {
          hasHappened = true;
          await happen();
        }
        return database.readAll<TRow>(statement);
      },
      writeBatch: (statements) => database.writeBatch(statements),
      backUp: () => database.backUp(),
    },
  };
}

describe('what a publishing pass reads (F50, task 1735)', () => {
  it('gives a store that is older than the database a higher number, though nothing changed', async () => {
    const olderFiles = new Map(target.files);
    // Somebody spoiled a file, so the same page was published again under the next number.
    await target.delete('history');
    rig.clock.nowMs += minuteMs;
    const { serial } = await buildPass(rig).publish();
    target.files.clear();
    for (const [key, file] of olderFiles) target.files.set(key, file);

    const next = await buildPass(rig).publish();
    expect(next.result).toBe(PublishResult.published);
    expect(next.serial).toBeGreaterThan(serial);
  });

  it('never takes back when the page last changed, and never says a time that is yet to come', async () => {
    rig.clock.nowMs += 10 * minuteMs;
    await changeIncident(rig, openId, 'It is worse');
    await buildPass(rig).publish();
    const changedAtMs = rig.clock.nowMs;
    expect((await readManifest(target)).changedAtMs).toBe(changedAtMs);

    // The newest row of the log is that of a clock that was behind.
    rig.clock.nowMs = changedAtMs - 5 * minuteMs;
    await database.writeBatch([{ sql: 'UPDATE change SET at = 0', values: [] }]);
    await changeIncident(rig, openId, 'It is over soon');
    rig.clock.nowMs = changedAtMs + minuteMs;
    await buildPass(rig).publish();
    expect((await readManifest(target)).changedAtMs).toBe(changedAtMs);

    // That of the next one is a day ahead.
    rig.clock.nowMs += 24 * 60 * minuteMs;
    await changeIncident(rig, openId, 'It is over');
    rig.clock.nowMs -= 24 * 60 * minuteMs;
    await buildPass(rig).publish();
    expect((await readManifest(target)).changedAtMs).toBe(rig.clock.nowMs);
  });

  it('dates a change that is made while the page is read, in this pass or in the next', async () => {
    const seen = new Set<string>();
    const isBetween = ({ sql }: IStatusStatement): boolean => {
      if (sql.startsWith('SELECT at FROM change')) seen.add('time');
      if (sql.startsWith('SELECT id, revision')) seen.add('rows');
      return seen.size === 2;
    };
    rig.clock.nowMs += minuteMs;
    const changedAtMs = rig.clock.nowMs;
    const interrupted = interruptRead(isBetween, () =>
      changeIncident(rig, openId, 'It got worse just now'),
    );
    await buildPass(interrupted).publish();
    expect(seen.size).toBe(2);
    rig.clock.nowMs += minuteMs;
    await buildPass(rig).publish();

    const model = await readFrontModel(target);
    expect(model?.events.find(({ id }) => id === openId)?.name).toBe('It got worse just now');
    expect(model?.changedAtMs).toBe(changedAtMs);
  });

  it('publishes nothing when the page got another time zone while it was read', async () => {
    const before = [...target.files.keys()].map((key) => target.files.get(key)?.entityTag);
    const interrupted = interruptRead(
      ({ sql }) => sql.startsWith('SELECT id, revision'),
      () =>
        changePage(rig, 'zone', {
          sql: "UPDATE page SET timeZone = 'Asia/Tokyo'",
          values: [],
        }),
    );
    await expect(buildPass(interrupted).publish()).rejects.toThrow('another time zone');
    expect([...target.files.keys()].map((key) => target.files.get(key)?.entityTag)).toEqual(before);

    await buildPass(rig).publish();
    expect((await readFrontModel(target))?.page.timeZone).toBe('Asia/Tokyo');
  });
});
