import type { IRunHistoryStore } from '@stainlex/monitor';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { D1RunHistoryStore } from './d1.run-history-store.js';
import { FakeGcsServer } from './fake-gcs-server.spec-support.js';
import { createGcsClient } from './gcs.spec-support.js';
import { InMemoryR2Bucket } from './in-memory-r2.spec-support.js';
import { InMemoryS3ObjectClient } from './in-memory-s3.spec-support.js';
import { R2RunHistoryStore } from './r2.run-history-store.js';
import { RoutingRunHistoryStore } from './routing.run-history-store.js';
import { SqliteD1Database } from './sqlite-d1.spec-support.js';

const cleanUps: Array<() => Promise<void>> = [];

/** Removes the folders and stops the servers of the stores built since the last call. */
export async function cleanUpHistoryStores(): Promise<void> {
  await Promise.all(cleanUps.splice(0).map((cleanUp) => cleanUp()));
}

/** The same schema as a database made before F50 has it. */
export const readOldD1Schema = (): string =>
  d1Schema.replace(/CREATE TABLE IF NOT EXISTS _stainlex_monitor_day [^;]+;/u, '');

/** The schema file `monitor init` writes for D1. */
export const d1Schema = readFileSync(
  fileURLToPath(
    new URL('../../../monitor/templates/cloudflare-monitor-d1-schema.sql', import.meta.url),
  ),
  'utf8',
);

const unusedSources = {
  s3Client: new InMemoryS3ObjectClient(),
  gcsClient: createGcsClient('http://127.0.0.1:9'),
};

/** A new store of each kind; `cleanUpHistoryStores` removes what they leave. */
export const historyStoreBuilders: Record<string, () => Promise<IRunHistoryStore>> = {
  file: () => {
    const directory = mkdtempSync(join(tmpdir(), 'stainlex-days-'));
    cleanUps.push(() => Promise.resolve(rmSync(directory, { recursive: true, force: true })));
    return Promise.resolve(new RoutingRunHistoryStore(directory, unusedSources));
  },
  S3: () => {
    const s3Client = new InMemoryS3ObjectClient();
    return Promise.resolve(
      new RoutingRunHistoryStore('s3://hist/team', { ...unusedSources, s3Client }),
    );
  },
  'Cloud Storage': async () => {
    const server = new FakeGcsServer();
    const gcsClient = createGcsClient(await server.start());
    cleanUps.push(() => server.stop());
    return new RoutingRunHistoryStore('gs://hist/team', { ...unusedSources, gcsClient });
  },
  R2: () => Promise.resolve(new R2RunHistoryStore(new InMemoryR2Bucket(), 'team/')),
  D1: () => Promise.resolve(new D1RunHistoryStore(new SqliteD1Database(d1Schema))),
};
