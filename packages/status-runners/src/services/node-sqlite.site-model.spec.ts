import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach } from 'vitest';

import { describeSiteModelContract } from '@stainlex/status/test-support/site-model-contract';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

let folder: string;
const openDatabases: NodeSqliteStatusDatabase[] = [];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'site-model-'));
});

afterEach(async () => {
  openDatabases.splice(0).forEach((database) => {
    database.close();
  });
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describeSiteModelContract('NodeSqliteStatusDatabase', async () => {
  const database = await NodeSqliteStatusDatabase.open(
    join(folder, `${String(openDatabases.length)}.sqlite`),
    'create',
  );
  openDatabases.push(database);
  return database;
});
