import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { compareIntake } from '@stainlex/status/test-support/emergency-intake-sequences';
import { forgetDays, rememberDays } from '@stainlex/status/test-support/remember-days';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

/** 510 were run when this was written (2026-12-29). */
const sequenceCount = 40;

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'intake-'));
  rememberDays();
});

afterEach(async () => {
  forgetDays();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('the database after it took in what was written without the admin (F50, task 1742)', () => {
  it('has the page the command lines draw, whatever the order and wherever it was stopped', async () => {
    let [fileCount, deathCount, editCount] = [0, 0, 0];
    for (let seed = 1; seed <= sequenceCount; seed += 1) {
      const path = join(folder, `${String(seed)}.sqlite`);
      const database = await NodeSqliteStatusDatabase.open(path, 'create');
      try {
        // Nobody needs these files after a power cut.
        await database.readAll({ sql: 'PRAGMA synchronous = OFF', values: [] });
        const end = await compareIntake(database, seed);
        fileCount += end.fileCount;
        deathCount += end.deathCount;
        editCount += end.editCount;
      } finally {
        database.close();
      }
    }
    expect(fileCount).toBeGreaterThan(8 * sequenceCount);
    expect(deathCount).toBeGreaterThan(3 * sequenceCount);
    expect(editCount).toBeGreaterThan(sequenceCount);
  }, 600_000);
});
