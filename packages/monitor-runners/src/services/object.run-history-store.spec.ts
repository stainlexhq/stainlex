import {
  MonitorCheckStatus,
  type IMonitorCheckResult,
  type IRunFailureDetail,
  type IRunHistoryRecord,
  type IRunHistoryStore,
  type IRunHistorySummary,
} from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import { InMemoryR2Bucket } from './in-memory-r2.spec-support.js';
import { InMemoryS3ObjectClient } from './in-memory-s3.spec-support.js';
import { R2RunHistoryStore } from './r2.run-history-store.js';
import { buildFeed } from './run-history.spec-support.js';
import { S3RunHistoryStore } from './s3.run-history-store.js';

const record = (startedAt: string, runId: string): IRunHistoryRecord => ({
  schemaVersion: 1,
  runId,
  location: 'eu-west',
  label: 'nightly',
  startedAt,
  finishedAt: startedAt,
  isFailing: false,
  deliveries: [],
  heartbeat: null,
  diagnosticCodes: [],
  checks: [],
});

const check: IMonitorCheckResult = {
  name: 'cards',
  file: 'monitors/cards.monitor.yml',
  status: MonitorCheckStatus.failed,
  attempts: 1,
  maxAttempts: 1,
  durationMs: 10,
  steps: [],
  recovered: false,
  missedRuns: 0,
  overlapSkipped: 0,
};

const detail = (startedAt: string, runId: string): IRunFailureDetail => ({
  runId,
  location: 'eu-west',
  startedAt,
  check,
});

const summary: IRunHistorySummary = {
  schemaVersion: 1,
  location: 'eu-west',
  updatedAt: '2026-12-18T10:00:01.000Z',
  checks: [],
};

const summaryKey = 'monitor/history/summary/eu-west.json';
const recordKey = 'monitor/history/runs/eu-west/2026-12-18/2026-12-18T10-00-00.000Z-r1.json';

interface IRig {
  store: IRunHistoryStore;
  keys(): string[];
  put(key: string, text: string): Promise<void>;
  text(key: string): string | undefined;
  breakStore(): void;
}

function s3Rig(): IRig {
  const client = new InMemoryS3ObjectClient();
  return {
    store: new S3RunHistoryStore(client, { bucket: 'hist', key: 'monitor' }),
    keys: () => [...client.objects.keys()].map((key) => key.slice('hist/'.length)),
    put: (key, text) => client.putObject('hist', key, text, 'application/json'),
    text: (key) => client.objects.get(`hist/${key}`),
    breakStore: (): void => {
      client.failure = new Error('AccessDenied');
    },
  };
}

function r2Rig(): IRig {
  const bucket = new InMemoryR2Bucket();
  return {
    store: new R2RunHistoryStore(bucket, 'monitor/'),
    keys: (): string[] => [...bucket.objects.keys()],
    put: async (key, text): Promise<void> => {
      await bucket.put(key, text, { httpMetadata: { contentType: 'application/json' } });
    },
    text: (key) => bucket.objects.get(key),
    breakStore: (): void => {
      bucket.failure = new Error('AccessDenied');
    },
  };
}

describe.each([
  ['S3', s3Rig],
  ['R2', r2Rig],
])('%s run history store (F48 M17, task 1211)', (_name, build) => {
  it('writes records under the location and day prefix', async () => {
    const rig = build();
    const outcome = await rig.store.writeRecord(record('2026-12-18T10:00:00.000Z', 'r1'));
    await rig.store.writeFailureDetail(detail('2026-12-18T10:00:00.000Z', 'r1'));
    expect(outcome).toEqual({ isWritten: true, problem: null, isConflict: false });
    expect(rig.keys().sort()).toEqual([
      'monitor/history/failures/eu-west/cards/2026-12-18T10-00-00.000Z-r1.json',
      recordKey,
    ]);
    expect(rig.text(recordKey)).toContain('"label": "nightly"');
  });

  it('reads a missing summary as null with no problem', async () => {
    const read = await build().store.readSummary('eu-west');
    expect(read).toEqual({ summary: null, problem: null, revision: null, isAccessFailure: false });
  });

  it('refuses a summary write over a changed ETag and raises a conflict', async () => {
    const rig = build();
    expect((await rig.store.writeSummary(summary, null)).isWritten).toBe(true);
    const read = await rig.store.readSummary('eu-west');
    expect(read.summary).toEqual(summary);
    expect(read.revision).not.toBeNull();

    await rig.put(summaryKey, JSON.stringify({ ...summary, updatedAt: 'changed' }));
    const outcome = await rig.store.writeSummary({ ...summary, updatedAt: 'mine' }, read.revision);

    expect(outcome.isWritten).toBe(false);
    expect(outcome.isConflict).toBe(true);
    expect(rig.text(summaryKey)).toContain('changed');
  });

  it('replaces the summary when the ETag is unchanged and keeps the revision of unreadable content', async () => {
    const rig = build();
    await rig.store.writeSummary(summary, null);
    const read = await rig.store.readSummary('eu-west');
    expect(
      (await rig.store.writeSummary({ ...summary, updatedAt: 'next' }, read.revision)).isWritten,
    ).toBe(true);
    await rig.put(summaryKey, '{"schemaVersion":');
    const unreadable = await rig.store.readSummary('eu-west');
    expect(unreadable.summary).toBeNull();
    expect(unreadable.problem).not.toBeNull();
    expect(unreadable.isAccessFailure).toBe(false);
    expect((await rig.store.writeSummary(summary, unreadable.revision)).isWritten).toBe(true);
    expect((await rig.store.listSummaries()).map((entry) => entry.summary?.location)).toEqual([
      'eu-west',
    ]);
  });

  it('lists one access-failure read and no failure details when the store cannot be listed', async () => {
    const rig = build();
    await rig.store.writeFailureDetail(detail('2026-12-18T10:00:00.000Z', 'r1'));
    rig.breakStore();
    const reads = await rig.store.listSummaries();
    expect(reads).toHaveLength(1);
    expect(reads[0]?.summary).toBeNull();
    expect(reads[0]?.isAccessFailure).toBe(true);
    expect(reads[0]?.problem).toContain('AccessDenied');
    expect(await rig.store.readFailureDetails('eu-west', 'cards', 5)).toEqual([]);
  });

  it('tells a status feed it cannot reach from one it cannot read (F50 task 1707)', async () => {
    const rig = build();
    await rig.put('monitor/history/feed/eu-west.json', '{"schemaVersion":2}');
    expect(await rig.store.readFeed('eu-west')).toMatchObject({
      feed: null,
      isAccessFailure: false,
    });
    rig.breakStore();
    const read = await rig.store.readFeed('eu-west');
    expect(read).toMatchObject({ feed: null, isAccessFailure: true });
    expect(read.problem).toContain('AccessDenied');
    expect(await rig.store.writeFeed(buildFeed('r1'))).toMatchObject({
      isWritten: false,
      isConflict: false,
    });
  });

  it('leaves out a failure detail that cannot be read', async () => {
    const rig = build();
    await rig.store.writeFailureDetail(detail('2026-12-18T10:00:00.000Z', 'r1'));
    await rig.store.writeFailureDetail(detail('2026-12-18T11:00:00.000Z', 'r2'));
    await rig.put(
      'monitor/history/failures/eu-west/cards/2026-12-18T12-00-00.000Z-r3.json',
      '{"runId":',
    );
    const details = await rig.store.readFailureDetails('eu-west', 'cards', 5);
    expect(details.map((entry) => entry.runId)).toEqual(['r2', 'r1']);
  });

  it('reads the newest failure details and prunes old days and details', async () => {
    const rig = build();
    for (const [day, runId] of [
      ['2026-12-16', 'a'],
      ['2026-12-17', 'b'],
      ['2026-12-18', 'c'],
    ] as const) {
      await rig.store.writeRecord(record(`${day}T10:00:00.000Z`, runId));
      await rig.store.writeFailureDetail(detail(`${day}T10:00:00.000Z`, runId));
    }
    await rig.store.writeSummary(summary, null);

    const newest = await rig.store.readFailureDetails('eu-west', 'cards', 2);
    expect(newest.map((entry) => entry.runId)).toEqual(['c', 'b']);

    await rig.store.prune('eu-west', '2026-12-17', 2, '2025-11-13');
    expect(rig.keys().sort()).toEqual(
      [
        'monitor/history/failures/eu-west/cards/2026-12-17T10-00-00.000Z-b.json',
        'monitor/history/failures/eu-west/cards/2026-12-18T10-00-00.000Z-c.json',
        'monitor/history/runs/eu-west/2026-12-17/2026-12-17T10-00-00.000Z-b.json',
        'monitor/history/runs/eu-west/2026-12-18/2026-12-18T10-00-00.000Z-c.json',
        summaryKey,
      ].sort(),
    );
  });
});

describe('S3RunHistoryStore create-only writes (design §1.3 S3-COND)', () => {
  it('answers a conflict when the record already exists and never rewrites it', async () => {
    const client = new InMemoryS3ObjectClient();
    const store = new S3RunHistoryStore(client, { bucket: 'hist', key: 'monitor/' });
    await store.writeRecord(record('2026-12-18T10:00:00.000Z', 'r1'));
    const again = await store.writeRecord({
      ...record('2026-12-18T10:00:00.000Z', 'r1'),
      label: 'rewritten',
    });
    expect(again.isConflict).toBe(true);
    expect(client.objects.get(`hist/${recordKey}`)).toContain('nightly');
  });

  it('answers a problem, never rejecting, when the bucket cannot be reached', async () => {
    const client = new InMemoryS3ObjectClient();
    client.failure = new Error('AccessDenied');
    const store = new S3RunHistoryStore(client, { bucket: 'hist', key: '' });
    const outcome = await store.writeSummary(summary, 'etag');
    expect(outcome).toEqual({
      isWritten: false,
      problem: 'Error: AccessDenied',
      isConflict: false,
    });
    expect((await store.readSummary('eu-west')).isAccessFailure).toBe(true);
  });
});
