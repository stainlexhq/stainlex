import { RetentionService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TickWorld, until } from '../test-support/tick-world.spec-support.js';
import { RetentionPartService } from './retention-part.service.js';

const minuteMs = 60_000;

let world: TickWorld;
let part: RetentionPartService;

/** Counts requests of long ago, each for an address of its own. */
async function insertOldCounts(count: number): Promise<void> {
  await world.access.server.database.writeBatch([
    {
      sql: `WITH RECURSIVE number(value) AS (SELECT 1 UNION ALL SELECT value + 1 FROM number WHERE value < ?1)
  INSERT INTO rateCount (bucket, windowStart, count) SELECT 'bucket' || value, 0, 1 FROM number`,
      values: [count],
    },
  ]);
}

async function countOld(): Promise<number> {
  const rows = await world.access.server.store.reader.readAll({
    sql: 'SELECT 1 FROM rateCount WHERE windowStart = 0',
    values: [],
  });
  return rows.length;
}

beforeEach(async () => {
  world = await TickWorld.open();
  const { clock, server } = world.access;
  part = new RetentionPartService(
    server.store.reader,
    new RetentionService(server.store, clock),
    clock,
  );
});

afterEach(() => world.access.close());

describe('RetentionPartService (F50, task 1770)', () => {
  it('goes on every minute while more is left, and then looks once an hour', async () => {
    const { clock } = world.access;
    await insertOldCounts(1_001);
    const left: number[] = [];
    for (let tick = 0; tick < 3; tick += 1) {
      await part.run();
      left.push(await countOld());
      clock.advance(minuteMs);
    }
    expect(left).toEqual([501, 1, 0]);

    await insertOldCounts(1);
    await part.run();
    expect(await countOld()).toBe(1);
    clock.advance(59 * minuteMs);
    await part.run();
    expect(await countOld()).toBe(0);
  });

  it('is a part of the tick', async () => {
    await insertOldCounts(1);
    const { loop } = await world.buildServer();
    loop.start();
    try {
      await until(async () => (await countOld()) === 0);
    } finally {
      await loop.stop();
    }
    expect(world.logLines).toEqual([]);
  });

  it('works before the set-up too, when an import may have read people already (task 1808)', async () => {
    const { database } = world.access.server;
    await database.writeBatch(
      ['PRAGMA defer_foreign_keys = ON', 'DELETE FROM page'].map((sql) => ({ sql, values: [] })),
    );
    await insertOldCounts(1);

    await part.run();

    expect(await countOld()).toBe(0);
  });
});
