import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type ISchedule, trySchedule } from '@stainlex/status/test-support/emergency-schedules';
import { forgetDays, rememberDays } from '@stainlex/status/test-support/remember-days';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const databases: NodeSqliteStatusDatabase[] = [];
let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'schedules-'));
  rememberDays();
});

afterEach(async () => {
  forgetDays();
  closeAll();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function closeAll(): void {
  databases.splice(0).forEach((database) => {
    database.close();
  });
}

let fileCount = 0;

/** @returns a new database without a table. */
async function openDatabase(): Promise<NodeSqliteStatusDatabase> {
  fileCount += 1;
  const path = join(folder, `${String(fileCount)}.sqlite`);
  const database = await NodeSqliteStatusDatabase.open(path, 'create');
  databases.push(database);
  // Nobody needs these files after a power cut.
  await database.readAll({ sql: 'PRAGMA synchronous = OFF', values: [] });
  return database;
}

/** Interrupts one writer after each of its calls. @returns how many orders there were. */
async function interruptEverywhere(
  scene: Pick<ISchedule, 'first' | 'isChanging'>,
  callsBetween: number,
): Promise<number> {
  for (let callsBefore = 1; ; callsBefore += 1) {
    const callCount = await trySchedule(openDatabase, { ...scene, callsBefore, callsBetween });
    closeAll();
    if (callCount <= callsBefore) return callsBefore;
  }
}

describe('a laptop and an admin with a real database at once (F50, task 1742)', () => {
  it('ends with everything once, wherever one of them is interrupted by the other', async () => {
    let orderCount = 0;
    for (const first of ['admin', 'laptop'] as const) {
      for (const callsBetween of [2, 5, 100]) {
        orderCount += await interruptEverywhere({ first, isChanging: true }, callsBetween);
      }
      orderCount += await interruptEverywhere({ first, isChanging: false }, 100);
    }
    expect(orderCount).toBeGreaterThan(80);
  }, 600_000);
});
