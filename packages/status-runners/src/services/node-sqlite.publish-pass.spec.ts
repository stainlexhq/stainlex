import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createGcsClient,
  FakeGcsServer,
  InMemoryS3ObjectClient,
} from '@stainlex/monitor-runners/test-support';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { describePublishPassContract } from '@stainlex/status/test-support/publish-pass-contract';
import { afterEach, beforeEach } from 'vitest';

import { FolderPublishTarget } from './folder.publish-target.js';
import { GcsPublishTarget } from './gcs.publish-target.js';
import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';
import { S3PublishTarget } from './s3.publish-target.js';

const location = { bucket: 'acme', prefix: 'status' };
const openDatabases: NodeSqliteStatusDatabase[] = [];
let folder: string;
let pageCount = 0;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'publish-pass-'));
});

afterEach(async () => {
  openDatabases.splice(0).forEach((database) => {
    database.close();
  });
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** @returns a new database without a table, which the spec closes after the test. */
async function openDatabase(): Promise<NodeSqliteStatusDatabase> {
  const database = await NodeSqliteStatusDatabase.open(
    join(folder, `${String(openDatabases.length)}.sqlite`),
    'create',
  );
  openDatabases.push(database);
  return database;
}

describePublishPassContract('a store in memory', {
  openDatabase,
  openTarget: () => {
    const target = new InMemoryPublishTarget();
    return Promise.resolve({
      openWriter: () => target.openWriter(),
      close: () => Promise.resolve(),
    });
  },
});

describePublishPassContract('a folder', {
  openDatabase,
  openTarget: () => {
    pageCount += 1;
    const path = join(folder, `page-${String(pageCount)}`);
    return Promise.resolve({
      openWriter: () => new FolderPublishTarget(path),
      close: () => Promise.resolve(),
    });
  },
});

describePublishPassContract('S3', {
  openDatabase,
  openTarget: () => {
    const client = new InMemoryS3ObjectClient();
    return Promise.resolve({
      openWriter: () => new S3PublishTarget(client, location),
      close: () => Promise.resolve(),
    });
  },
});

describePublishPassContract('Cloud Storage', {
  openDatabase,
  openTarget: async () => {
    const server = new FakeGcsServer();
    const origin = await server.start();
    return {
      openWriter: (): GcsPublishTarget => new GcsPublishTarget(createGcsClient(origin), location),
      close: (): Promise<void> => server.stop(),
    };
  },
});
