import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach } from 'vitest';

import { describeStatusStoreContract } from '@stainlex/status/test-support/status-store-contract';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

let folder: string;
const openDatabases: NodeSqliteStatusDatabase[] = [];

/** @returns a connection of its own to the test's file, which the spec closes after the test. */
async function openConnection(): Promise<NodeSqliteStatusDatabase> {
  const database = await NodeSqliteStatusDatabase.open(join(folder, 'status.sqlite'), 'create');
  openDatabases.push(database);
  return database;
}

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'status-store-'));
});

afterEach(async () => {
  openDatabases.splice(0).forEach((database) => {
    database.close();
  });
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describeStatusStoreContract('NodeSqliteStatusDatabase', {
  openTwice: async () => [await openConnection(), await openConnection()],
});
