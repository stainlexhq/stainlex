import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readFeedTexts } from '@stainlex/status/test-support/feeds';
import { findPrivateStrings } from '@stainlex/status/test-support/private-strings';
import { buildDatabases, buildModel } from '@stainlex/status/test-support/site-model-fixture';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

describe('the feeds of a full database (F50, task 1767)', () => {
  it('publishes no marked private string', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'feeds-'));
    const database = await NodeSqliteStatusDatabase.open(join(folder, 'status.sqlite'), 'create');
    try {
      // `openFull` fills the database with `fillFullDatabase`, which marks every private value.
      const { openFull } = buildDatabases(() => Promise.resolve(database));
      const files = readFeedTexts(await buildModel(await openFull()));
      const text = JSON.stringify([...files]);

      expect([...files.keys()]).toEqual(['history.rss', 'history.atom']);
      expect(text).toContain('Some card payments are failing');
      expect(findPrivateStrings(text)).toEqual([]);
    } finally {
      database.close();
      await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
