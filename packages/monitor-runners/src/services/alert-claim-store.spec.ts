import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  alertClaimsKept,
  AlertClaimKind,
  ClaimCreateOutcome,
  toRunHistoryText,
  type IAlertClaim,
  type IAlertClaimStore,
  type IRunHistoryStore,
} from '@stainlex/monitor';
import { afterEach, describe, expect, it } from 'vitest';

import { D1RunHistoryStore } from './d1.run-history-store.js';
import { FakeGcsServer } from './fake-gcs-server.spec-support.js';
import { GcsRunHistoryStore } from './gcs.run-history-store.js';
import { createGcsClient } from './gcs.spec-support.js';
import { InMemoryD1HistoryDatabase } from './in-memory-d1-history.spec-support.js';
import { InMemoryR2Bucket } from './in-memory-r2.spec-support.js';
import { InMemoryS3ObjectClient } from './in-memory-s3.spec-support.js';
import { R2RunHistoryStore } from './r2.run-history-store.js';
import { RoutingRunHistoryStore } from './routing.run-history-store.js';
import { S3RunHistoryStore } from './s3.run-history-store.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) {
    await cleanup();
  }
});

/** Claim `seq` of check `cards` by `location`. */
function claimOf(seq: number, location: string): IAlertClaim {
  return {
    check: 'cards',
    seq,
    kind: seq % 2 === 1 ? AlertClaimKind.open : AlertClaimKind.resolve,
    location,
    claimedAt: '2026-12-22T10:00:00.000Z',
    runId: `run-${location}-${seq}`,
    failingLocations: ['eu-west', 'us-east'],
    freshLocations: ['eu-west', 'us-east'],
  };
}

/** The S3 store, create-only by `If-None-Match: *` (S3-COND). */
function s3Store(): Promise<IRunHistoryStore & IAlertClaimStore> {
  return Promise.resolve(
    new S3RunHistoryStore(new InMemoryS3ObjectClient(), { bucket: 'hist', key: 'monitor' }),
  );
}

/** The Cloud Storage store, create-only by `ifGenerationMatch=0`, on a loopback fake. */
async function gcsStore(): Promise<IRunHistoryStore & IAlertClaimStore> {
  const server = new FakeGcsServer();
  const origin = await server.start();
  cleanups.push(() => server.stop());
  return new GcsRunHistoryStore(createGcsClient(origin), 'gs://history-bucket/monitor');
}

/** The D1 store, create-only by the `(checkName, seq)` primary key, in memory. */
function d1Store(): Promise<IRunHistoryStore & IAlertClaimStore> {
  return Promise.resolve(new D1RunHistoryStore(new InMemoryD1HistoryDatabase()));
}

/** The CLI's file store, through the routing store core binds. */
function routedFileStore(): Promise<IRunHistoryStore & IAlertClaimStore> {
  const directory = mkdtempSync(join(tmpdir(), 'monitor-claims-'));
  cleanups.push(() => Promise.resolve(rmSync(directory, { recursive: true, force: true })));
  return Promise.resolve(
    new RoutingRunHistoryStore(directory, {
      s3Client: new InMemoryS3ObjectClient(),
      gcsClient: createGcsClient('http://127.0.0.1:9'),
    }),
  );
}

describe.each([
  ['S3', s3Store, alertClaimsKept],
  ['Cloud Storage', gcsStore, alertClaimsKept],
  ['D1', d1Store, alertClaimsKept + 2],
  ['file (routed)', routedFileStore, alertClaimsKept],
])('%s quorum claims (F48 M17, task 1251)', (_name, build, keptAfterPrune) => {
  it('reads the newest claims newest first, and retention keeps the newest alertClaimsKept (D1 keeps every row)', async () => {
    const store = await build();
    for (let seq = 1; seq <= alertClaimsKept + 2; seq += 1) {
      await store.createClaim(claimOf(seq, 'eu-west'));
    }

    expect((await store.readClaims('cards', 3)).map(({ seq }) => seq)).toEqual([12, 11, 10]);
    await store.prune('eu-west', '2026-01-01', 100, '2024-11-28');
    const kept = await store.readClaims('cards', 100);
    expect(kept).toHaveLength(keptAfterPrune);
    expect(kept[0]?.seq).toBe(alertClaimsKept + 2);
    expect((await store.latestClaim('cards'))?.seq).toBe(alertClaimsKept + 2);
    expect(await store.readClaims('other', 3)).toEqual([]);
  });

  it('lets one of two racing locations create the claim', async () => {
    const store = await build();

    const outcomes = await Promise.all([
      store.createClaim(claimOf(1, 'eu-west')),
      store.createClaim(claimOf(1, 'us-east')),
    ]);

    expect([...outcomes].sort()).toEqual(
      [ClaimCreateOutcome.created, ClaimCreateOutcome.exists].sort(),
    );
    const winner = outcomes[0] === ClaimCreateOutcome.created ? 'eu-west' : 'us-east';
    expect(await store.latestClaim('cards')).toEqual(claimOf(1, winner));
  });

  it('reads the claim with the highest seq, and none for a check with no claim', async () => {
    const store = await build();
    expect(await store.latestClaim('cards')).toBeNull();

    for (const seq of [1, 2, 3, 10]) {
      expect(await store.createClaim(claimOf(seq, 'eu-west'))).toBe(ClaimCreateOutcome.created);
    }

    expect((await store.latestClaim('cards'))?.seq).toBe(10);
    expect(await store.latestClaim('other')).toBeNull();
  });
});

describe('claim store failures (F48 M17, task 1251)', () => {
  it('answers unavailable from the R2 binding, whose create-only form is UNCONFIRMED (raw 14 G3)', async () => {
    const bucket = new InMemoryR2Bucket();
    const store = new R2RunHistoryStore(bucket, 'monitor/');

    expect(await store.createClaim(claimOf(1, 'eu-west'))).toBe(ClaimCreateOutcome.unavailable);
    expect([...bucket.objects.keys()]).toEqual([]);
    await bucket.put(
      'monitor/history/claims/cards/0000000001.json',
      toRunHistoryText(claimOf(1, 'eu-west')),
      {
        httpMetadata: { contentType: 'application/json' },
      },
    );
    expect(await store.latestClaim('cards')).toEqual(claimOf(1, 'eu-west'));
  });

  it('answers unavailable for a failed write and rejects a listing that fails', async () => {
    const client = new InMemoryS3ObjectClient();
    client.failure = new Error('AccessDenied');
    const store = new S3RunHistoryStore(client, { bucket: 'hist', key: '' });
    const database = new InMemoryD1HistoryDatabase();
    database.isFailing = true;
    const d1 = new D1RunHistoryStore(database);

    expect(await store.createClaim(claimOf(1, 'eu-west'))).toBe(ClaimCreateOutcome.unavailable);
    await expect(store.latestClaim('cards')).rejects.toThrow('AccessDenied');
    expect(await d1.createClaim(claimOf(1, 'eu-west'))).toBe(ClaimCreateOutcome.unavailable);
    await expect(d1.latestClaim('cards')).rejects.toThrow('unavailable');
  });

  it('rejects a newest claim that is not a claim of the check', async () => {
    const client = new InMemoryS3ObjectClient();
    const store = new S3RunHistoryStore(client, { bucket: 'hist', key: '' });
    await client.putObject(
      'hist',
      'history/claims/cards/0000000001.json',
      '{"check":',
      'application/json',
    );

    await expect(store.latestClaim('cards')).rejects.toThrow('not a readable claim');
  });
});
