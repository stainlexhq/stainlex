import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import type { IPageTruth } from '@stainlex/status/test-support/publish-orders-world';
import {
  changeIncident,
  deleteIncident,
  openPublishRig,
} from '@stainlex/status/test-support/publish-pass-fixture';
import { forgetDays, rememberDays } from '@stainlex/status/test-support/remember-days';
import { vi } from 'vitest';

import { NodeSqliteStatusDatabase } from './node-sqlite.status-database.js';

/** Ten times what the longest search takes on a laptop. Each has to end within it on a slow runner too. */
export const searchTimeoutMs = 300_000;

/** Leaves two incidents of the full database, an open one and a past one, so that a page is drawn in no time. */
const smallPageStatements = [
  ...['componentStatusSpan', 'componentDay', 'componentCheck', 'componentClaim'],
  ...['incidentComponent', 'subscriberComponent', 'signal', 'component', 'componentGroup'],
].map((table) => ({ sql: `DELETE FROM ${table}`, values: [] }));

/** Keeps the small pages that the searches through the orders of two writers begin from, each in a database of its own. */
export class PageTruths {
  private readonly databases: NodeSqliteStatusDatabase[] = [];

  private folder = '';

  /**
   * Makes the folder, and lets hashes be made without a trip to another thread: a search takes hundreds of thousands. No
   * Vitest mock does it, because one keeps the bytes of every call.
   */
  async open(): Promise<void> {
    this.folder = await mkdtemp(join(tmpdir(), 'publish-orders-'));
    rememberDays();
    const digest = (_: string, bytes: Uint8Array): Promise<ArrayBuffer> =>
      Promise.resolve(Uint8Array.from(createHash('sha256').update(bytes).digest()).buffer);
    vi.stubGlobal('crypto', { subtle: { digest } });
  }

  /** Closes and deletes the databases. */
  async close(): Promise<void> {
    vi.unstubAllGlobals();
    forgetDays();
    this.databases.forEach((database) => {
      database.close();
    });
    await rm(this.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }

  /**
   * Makes a small page after a number of changes.
   *
   * @param mark - what the last change names the open incident.
   * @param changeCount - how many changes there were.
   * @param isPastDeleted - whether the past incident was deleted before them.
   * @returns the page.
   */
  async openTruth(mark: string, changeCount: number, isPastDeleted = false): Promise<IPageTruth> {
    const path = join(this.folder, `${String(this.databases.length)}.sqlite`);
    const database = await NodeSqliteStatusDatabase.open(path, 'create');
    this.databases.push(database);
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
}
