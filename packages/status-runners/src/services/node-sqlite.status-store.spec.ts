import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach } from 'vitest';

import { describeStatusClockContract } from '@stainlex/status/test-support/status-clock-contract';
import { describeStatusComponentsContract } from '@stainlex/status/test-support/status-components-contract';
import { describeStatusDowntimesContract } from '@stainlex/status/test-support/status-downtimes-contract';
import { describeStatusDraftsContract } from '@stainlex/status/test-support/status-drafts-contract';
import { describeStatusIncidentsContract } from '@stainlex/status/test-support/status-incidents-contract';
import { describeStatusLinkedPagesContract } from '@stainlex/status/test-support/status-linked-pages-contract';
import { describeStatusNoticesContract } from '@stainlex/status/test-support/status-notices-contract';
import { describeStatusRetentionContract } from '@stainlex/status/test-support/status-retention-contract';
import { describeStatusStoreContract } from '@stainlex/status/test-support/status-store-contract';
import type { IStatusStoreDatabases } from '@stainlex/status/test-support/status-store-fixture';
import { describeStatusTellingContract } from '@stainlex/status/test-support/status-telling-contract';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

let folder: string;
const openDatabases: NodeSqliteStatusDatabase[] = [];

/** @returns a connection of its own to one of the test's files, which the spec closes after the test. */
async function openConnection(fileNumber: number): Promise<NodeSqliteStatusDatabase> {
  const database = await NodeSqliteStatusDatabase.open(
    join(folder, `${String(fileNumber)}.sqlite`),
    'create',
  );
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

const databases: IStatusStoreDatabases = {
  openTwice: async () => {
    const fileNumber = openDatabases.length;
    return [await openConnection(fileNumber), await openConnection(fileNumber)];
  },
};

describeStatusStoreContract('NodeSqliteStatusDatabase', databases);
describeStatusComponentsContract('NodeSqliteStatusDatabase', databases);
describeStatusIncidentsContract('NodeSqliteStatusDatabase', databases);
describeStatusDowntimesContract('NodeSqliteStatusDatabase', databases);
describeStatusClockContract('NodeSqliteStatusDatabase', databases);
describeStatusDraftsContract('NodeSqliteStatusDatabase', databases);
describeStatusNoticesContract('NodeSqliteStatusDatabase', databases);
describeStatusLinkedPagesContract('NodeSqliteStatusDatabase', databases);
describeStatusRetentionContract('NodeSqliteStatusDatabase', databases);
describeStatusTellingContract('NodeSqliteStatusDatabase', databases);
