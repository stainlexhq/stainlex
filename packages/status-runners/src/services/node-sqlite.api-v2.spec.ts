import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readApiV2Texts } from '@stainlex/status/test-support/api-v2-files';
import { findPrivateStrings } from '@stainlex/status/test-support/private-strings';
import { buildDatabases, buildModel } from '@stainlex/status/test-support/site-model-fixture';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

describe('the /api/v2 files of a full database (F50, task 1766)', () => {
  it('publishes no marked private string', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'api-v2-'));
    const database = await NodeSqliteStatusDatabase.open(join(folder, 'status.sqlite'), 'create');
    try {
      // `openFull` fills the database with `fillFullDatabase`, which marks every private value.
      const { openFull } = buildDatabases(() => Promise.resolve(database));
      const files = readApiV2Texts(await buildModel(await openFull()));
      const text = JSON.stringify([...files]);

      expect(files.has('incidents/outage000001')).toBe(true);
      expect(text).toContain('Some card payments are failing');
      expect(findPrivateStrings(text)).toEqual([]);
    } finally {
      database.close();
      await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
