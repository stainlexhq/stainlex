import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { tryEveryOrder } from '@stainlex/status/test-support/publish-orders';
import type { IPageTruth } from '@stainlex/status/test-support/publish-orders-world';
import {
  changeIncident,
  deleteIncident,
  openPublishRig,
} from '@stainlex/status/test-support/publish-pass-fixture';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

/** Far more than a search takes, for a machine that does other work. */
const searchTimeoutMs = 900_000;

/** Leaves two incidents of the full database, an open one and a past one, so that a page is drawn in no time. */
const smallPageStatements = [
  ...['componentStatusSpan', 'componentDay', 'componentCheck', 'componentClaim'],
  ...['incidentComponent', 'signal', 'component', 'componentGroup'],
].map((table) => ({ sql: `DELETE FROM ${table}`, values: [] }));

const databases: NodeSqliteStatusDatabase[] = [];
let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'publish-orders-'));
  // The same hashes, without a trip to another thread for each: a search takes hundreds of thousands.
  vi.spyOn(crypto.subtle, 'digest').mockImplementation((_, body) => {
    const bytes = body instanceof Uint8Array ? body : new Uint8Array();
    return Promise.resolve(Uint8Array.from(createHash('sha256').update(bytes).digest()).buffer);
  });
});

afterAll(async () => {
  vi.restoreAllMocks();
  databases.forEach((database) => {
    database.close();
  });
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Makes a small page after a number of changes, the last of which names the open incident. */
async function openTruth(
  mark: string,
  changeCount: number,
  isPastDeleted = false,
): Promise<IPageTruth> {
  const path = join(folder, `${String(databases.length)}.sqlite`);
  const database = await NodeSqliteStatusDatabase.open(path, 'create');
  databases.push(database);
  const rig = await openPublishRig(database, new InMemoryPublishTarget());
  await database.writeBatch([
    ...smallPageStatements,
    { sql: "DELETE FROM incident WHERE id = 'upgrade00001'", values: [] },
  ]);
  if (isPastDeleted) await deleteIncident(rig, 'slowreports1');
  for (let change = 1; change < changeCount; change += 1) {
    await changeIncident(rig, 'outage000001', `Change ${String(change)}`);
  }
  await changeIncident(rig, 'outage000001', mark);
  return { mark, database };
}

describe('two publishers of one page (F50, task 1736)', () => {
  it(
    'ends right for two publishers in every order of their writes',
    async () => {
      // Two servers on one database: the second one started by mistake, or a pass that outlived its lease.
      const { orders } = await tryEveryOrder({
        published: await openTruth('It began', 1),
        first: await openTruth('It is worse', 2),
        second: null,
        changed: await openTruth('It is over soon', 3, true),
      });
      expect(orders).toBeGreaterThan(20_000_000_000);
    },
    searchTimeoutMs,
  );

  it(
    'ends right in every order for two publishers that do not agree',
    async () => {
      // Each has a database of its own, or none, as a person at the command line.
      const { orders } = await tryEveryOrder({
        published: await openTruth('It began', 1),
        first: await openTruth('It is worse', 2),
        second: await openTruth('Told from a laptop', 2),
        changed: null,
      });
      expect(orders).toBeGreaterThan(400_000_000);
    },
    searchTimeoutMs,
  );
});
