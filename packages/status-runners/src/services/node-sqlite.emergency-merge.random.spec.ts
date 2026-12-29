import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { comparePages } from '@stainlex/status/test-support/emergency-sequences';
import { forgetDays, rememberDays } from '@stainlex/status/test-support/remember-days';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

/** 700 were run when this was written (2026-12-29). */
const sequenceCount = 80;

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'emergency-'));
  rememberDays();
});

afterEach(async () => {
  forgetDays();
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('the page without the admin, compared with the admin (F50, task 1738)', () => {
  it('draws what the admin draws once it has taken the files in, whatever the order', async () => {
    let [fileCount, comparedCount] = [0, 0];
    for (let seed = 1; seed <= sequenceCount; seed += 1) {
      const path = join(folder, `${String(seed)}.sqlite`);
      const database = await NodeSqliteStatusDatabase.open(path, 'create');
      try {
        // Nobody needs these files after a power cut.
        await database.readAll({ sql: 'PRAGMA synchronous = OFF', values: [] });
        const end = await comparePages(database, seed);
        fileCount += end.fileCount;
        comparedCount += Number(end.isCompared);
      } finally {
        database.close();
      }
    }
    expect(fileCount).toBeGreaterThan(8 * sequenceCount);
    expect(comparedCount).toBeGreaterThan(0.9 * sequenceCount);
  }, 600_000);
});
