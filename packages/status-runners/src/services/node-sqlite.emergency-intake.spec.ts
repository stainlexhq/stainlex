import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describeEmergencyIntakeContract } from '@stainlex/status/test-support/emergency-intake-contract';
import { holdToD1Limits } from '@stainlex/status/test-support/d1-limits';
import { afterEach, beforeEach } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

const openDatabases: NodeSqliteStatusDatabase[] = [];
let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'emergency-intake-'));
});

afterEach(async () => {
  openDatabases.splice(0).forEach((database) => {
    database.close();
  });
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describeEmergencyIntakeContract('SQLite', async () => {
  const path = join(folder, `${String(openDatabases.length)}.sqlite`);
  const database = await NodeSqliteStatusDatabase.open(path, 'create');
  openDatabases.push(database);
  // Nobody needs these files after a power cut.
  await database.readAll({ sql: 'PRAGMA synchronous = OFF', values: [] });
  return holdToD1Limits(database);
});
