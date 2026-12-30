import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

import {
  MonitorCheckStatus,
  GlobalTimer,
  RunHistoryService,
  type IMonitorCheckResult,
  type IMonitorRunReport,
  type IRunHistoryStore,
} from '@stainlex/monitor';
import { afterEach, describe, expect, it } from 'vitest';

import type { IRunHistoryStoreSources } from '../interfaces/i-run-history-store-sources.js';
import { D1RunHistoryStore } from './d1.run-history-store.js';
import { FakeGcsServer } from './fake-gcs-server.spec-support.js';
import { createGcsClient } from './gcs.spec-support.js';
import { InMemoryD1HistoryDatabase } from './in-memory-d1-history.spec-support.js';
import { InMemoryR2Bucket } from './in-memory-r2.spec-support.js';
import { InMemoryS3ObjectClient } from './in-memory-s3.spec-support.js';
import { R2RunHistoryStore } from './r2.run-history-store.js';
import { RoutingRunHistoryStore } from './routing.run-history-store.js';
import { buildFeed, specLocation } from './run-history.spec-support.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) {
    await cleanup();
  }
});

/** One store under test and the keys it holds, relative to the history value's prefix (D1: the rows, as keys). */
interface IHistoryRig {
  store: IRunHistoryStore;
  keys(): string[];
}

/** Clients that no spec here reaches unless its rig routes to them: S3 in memory, Cloud Storage on a closed port. */
function unusedSources(): IRunHistoryStoreSources {
  return {
    s3Client: new InMemoryS3ObjectClient(),
    gcsClient: createGcsClient('http://127.0.0.1:9'),
  };
}

/** The CLI's `--history <dir>`, through the routing store core binds. */
function fileRig(): Promise<IHistoryRig> {
  const directory = mkdtempSync(join(tmpdir(), 'monitor-history-route-'));
  cleanups.push(() => Promise.resolve(rmSync(directory, { recursive: true, force: true })));
  return Promise.resolve({
    store: new RoutingRunHistoryStore(directory, unusedSources()),
    keys: () =>
      readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) =>
          relative(directory, join(entry.parentPath, entry.name)).split(sep).join('/'),
        )
        .sort(),
  });
}

/** The CLI's (and Lambda's) `s3://hist/team/`, through the routing store, over the in-memory S3 client. */
function s3Rig(): Promise<IHistoryRig> {
  const client = new InMemoryS3ObjectClient();
  return Promise.resolve({
    store: new RoutingRunHistoryStore('s3://hist/team/', { ...unusedSources(), s3Client: client }),
    keys: () => [...client.objects.keys()].map((key) => key.slice('hist/team/'.length)).sort(),
  });
}

/** The CLI's (and Cloud Run's) `gs://hist/team`, through the routing store, over the loopback fake Cloud Storage. */
async function gcsRig(): Promise<IHistoryRig> {
  const server = new FakeGcsServer();
  const origin = await server.start();
  cleanups.push(() => server.stop());
  return {
    store: new RoutingRunHistoryStore('gs://hist/team', {
      ...unusedSources(),
      gcsClient: createGcsClient(origin),
    }),
    keys: () =>
      server
        .namesUnder('hist', 'team/')
        .map((name) => name.slice('team/'.length))
        .sort(),
  };
}

/** The Workers runner's R2 binding, kept at the bucket's root as its entry builds it. */
function r2Rig(): Promise<IHistoryRig> {
  const bucket = new InMemoryR2Bucket();
  return Promise.resolve({
    store: new R2RunHistoryStore(bucket, ''),
    keys: () => [...bucket.objects.keys()].sort(),
  });
}

/** The Workers runner's D1 binding; each row is named by the key an object store would give it. */
function d1Rig(): Promise<IHistoryRig> {
  const database = new InMemoryD1HistoryDatabase();
  const runName = (startedAt: string, runId: string): string =>
    `${startedAt.replaceAll(':', '-')}-${runId}.json`;
  return Promise.resolve({
    store: new D1RunHistoryStore(database),
    keys: () =>
      [
        ...database.runs.map(
          ({ location, startedAt, runId }) =>
            `history/runs/${location}/${startedAt.slice(0, 10)}/${runName(startedAt, runId)}`,
        ),
        ...database.failures.map(
          ({ location, checkName, startedAt, runId }) =>
            `history/failures/${location}/${checkName}/${runName(startedAt, runId)}`,
        ),
        ...database.dayTable
          .select<{ location: string; day: string }>(
            'SELECT DISTINCT location, day FROM _stainlex_monitor_day',
          )
          .map(({ location, day }) => `history/days/${location}/${day}.json`),
        ...database.summaries.map(({ location }) => `history/summary/${location}.json`),
      ].sort(),
  });
}

const failedCheck: IMonitorCheckResult = {
  name: 'cards',
  file: 'monitors/cards.monitor.yml',
  status: MonitorCheckStatus.failed,
  attempts: 1,
  maxAttempts: 1,
  durationMs: 840,
  steps: [],
  recovered: false,
  missedRuns: 0,
  overlapSkipped: 0,
};

const passedCheck: IMonitorCheckResult = {
  ...failedCheck,
  status: MonitorCheckStatus.passed,
  durationMs: 120,
};

function report(startedAt: string, check: IMonitorCheckResult): IMonitorRunReport {
  return {
    schemaVersion: 1,
    label: 'nightly',
    startedAt,
    finishedAt: startedAt.replace('.000Z', '.900Z'),
    isFailing: check.status === MonitorCheckStatus.failed,
    checks: [check],
    notifications: [],
    diagnostics: [],
  };
}

/** One run a spec records: where and when it ran, its id and its one check. */
interface ISpecRun {
  location: string;
  startedAt: string;
  runId: string;
  check: IMonitorCheckResult;
}

/** Records one run at one location, as the persistence hook will. */
async function recordRun(store: IRunHistoryStore, run: ISpecRun): Promise<string[]> {
  const { location, startedAt, runId, check } = run;
  const diagnostics = await new RunHistoryService().record(
    { report: report(startedAt, check), runId, location, deliveries: [], heartbeat: null },
    {
      store,
      history: 'history',
      keepDays: 30,
      failureDetailKept: 100,
      clock: { now: () => new Date(startedAt) },
      timer: new GlobalTimer(),
      redactionSet: { secrets: [] },
    },
  );
  return diagnostics.map(({ code }) => code);
}

describe('RoutingRunHistoryStore (F48 M17, task 1213)', () => {
  it('keeps an s3:// history in S3 and a gs:// one in Cloud Storage under its prefix, and any other value on disk', async () => {
    const s3 = await s3Rig();
    const file = await fileRig();
    const gcs = await gcsRig();
    await recordRun(s3.store, {
      location: 'eu-west',
      startedAt: '2026-12-18T10:00:00.000Z',
      runId: 'r1',
      check: passedCheck,
    });
    await recordRun(file.store, {
      location: 'eu-west',
      startedAt: '2026-12-18T10:00:00.000Z',
      runId: 'r1',
      check: passedCheck,
    });
    await recordRun(gcs.store, {
      location: 'eu-west',
      startedAt: '2026-12-18T10:00:00.000Z',
      runId: 'r1',
      check: passedCheck,
    });
    const keys = [
      'history/days/eu-west/2026-12-18.json',
      'history/runs/eu-west/2026-12-18/2026-12-18T10-00-00.000Z-r1.json',
      'history/summary/eu-west.json',
    ];
    expect(s3.keys()).toEqual(keys);
    expect(file.keys()).toEqual(keys);
    expect(gcs.keys()).toEqual(keys);
  });
});

describe('status feed (F50 task 1707)', () => {
  const objectRigs = [
    ['file', fileRig],
    ['S3', s3Rig],
    ['Cloud Storage', gcsRig],
    ['R2', r2Rig],
  ] as const;

  it('writes the feed under the same key in every object store', async () => {
    for (const [name, build] of objectRigs) {
      const rig = await build();
      expect(await rig.store.readFeed(specLocation), name).toEqual({
        feed: null,
        problem: null,
        isAccessFailure: false,
      });
      for (const runId of ['r1', 'r2']) {
        expect(await rig.store.writeFeed(buildFeed(runId)), name).toEqual({
          isWritten: true,
          problem: null,
          isConflict: false,
        });
      }
      expect(rig.keys(), name).toEqual(['history/feed/eu-west.json']);
      expect((await rig.store.readFeed(specLocation)).feed, name).toEqual(buildFeed('r2'));
      await rig.store.prune(specLocation, '2027-12-29', 0, '2027-12-29');
      expect(rig.keys(), name).toEqual(['history/feed/eu-west.json']);
    }
  });
});

describe.each([
  ['file', fileRig],
  ['S3', s3Rig],
  ['Cloud Storage', gcsRig],
  ['R2', r2Rig],
  ['D1', d1Rig],
])('m17-history-acceptance (%s store, appendix §E)', (_name, build) => {
  it('m17-history-acceptance-1: a run writes a record and a summary, a second run updates it, retention deletes an old day', async () => {
    const rig = await build();
    expect(
      await recordRun(rig.store, {
        location: 'eu-west',
        startedAt: '2026-12-01T10:00:00.000Z',
        runId: 'r1',
        check: failedCheck,
      }),
    ).toEqual([]);
    expect(rig.keys()).toEqual([
      'history/days/eu-west/2026-12-01.json',
      'history/failures/eu-west/cards/2026-12-01T10-00-00.000Z-r1.json',
      'history/runs/eu-west/2026-12-01/2026-12-01T10-00-00.000Z-r1.json',
      'history/summary/eu-west.json',
    ]);

    expect(
      await recordRun(rig.store, {
        location: 'eu-west',
        startedAt: '2026-12-18T10:00:00.000Z',
        runId: 'r2',
        check: passedCheck,
      }),
    ).toEqual([]);
    const { summary } = await rig.store.readSummary('eu-west');
    expect(summary?.checks.map(({ recent }) => recent.map(({ status }) => status))).toEqual([
      [MonitorCheckStatus.failed, MonitorCheckStatus.passed],
    ]);
    expect(summary?.updatedAt).toBe('2026-12-18T10:00:00.900Z');

    await rig.store.prune('eu-west', '2026-12-18', 100, '2025-11-14');
    expect(rig.keys()).toEqual([
      'history/days/eu-west/2026-12-01.json',
      'history/days/eu-west/2026-12-18.json',
      'history/failures/eu-west/cards/2026-12-01T10-00-00.000Z-r1.json',
      'history/runs/eu-west/2026-12-18/2026-12-18T10-00-00.000Z-r2.json',
      'history/summary/eu-west.json',
    ]);
  });

  it('m17-history-acceptance-2: two locations run at once on one store and no key collides', async () => {
    const rig = await build();
    const startedAt = '2026-12-18T10:00:00.000Z';
    const written = await Promise.all([
      recordRun(rig.store, {
        location: 'eu-west',
        startedAt,
        runId: 'r1',
        check: failedCheck,
      }),
      recordRun(rig.store, {
        location: 'us-east',
        startedAt,
        runId: 'r2',
        check: failedCheck,
      }),
    ]);
    expect(written).toEqual([[], []]);
    expect(rig.keys()).toEqual([
      'history/days/eu-west/2026-12-18.json',
      'history/days/us-east/2026-12-18.json',
      'history/failures/eu-west/cards/2026-12-18T10-00-00.000Z-r1.json',
      'history/failures/us-east/cards/2026-12-18T10-00-00.000Z-r2.json',
      'history/runs/eu-west/2026-12-18/2026-12-18T10-00-00.000Z-r1.json',
      'history/runs/us-east/2026-12-18/2026-12-18T10-00-00.000Z-r2.json',
      'history/summary/eu-west.json',
      'history/summary/us-east.json',
    ]);
    const summaries = await rig.store.listSummaries();
    expect(summaries.map(({ summary }) => summary?.location)).toEqual(['eu-west', 'us-east']);
  });
});
