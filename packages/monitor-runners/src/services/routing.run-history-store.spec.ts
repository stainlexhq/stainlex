import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

import {
  MonitorCheckStatus,
  RunHistoryService,
  type IMonitorCheckResult,
  type IMonitorRunReport,
  type IRunHistoryStore,
} from '@stainlex/monitor';
import { afterEach, describe, expect, it } from 'vitest';

import { InMemoryR2Bucket } from './in-memory-r2.spec-support.js';
import { InMemoryS3ObjectClient } from './in-memory-s3.spec-support.js';
import { R2RunHistoryStore } from './r2.run-history-store.js';
import { RoutingRunHistoryStore } from './routing.run-history-store.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** One store under test and the keys it holds, relative to the history value's prefix. */
interface IHistoryRig {
  store: IRunHistoryStore;
  keys(): string[];
}

/** The CLI's `--history <dir>`, through the routing store core binds. */
function fileRig(): IHistoryRig {
  const directory = mkdtempSync(join(tmpdir(), 'monitor-history-route-'));
  directories.push(directory);
  return {
    store: new RoutingRunHistoryStore(directory, { s3Client: new InMemoryS3ObjectClient() }),
    keys: () =>
      readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) =>
          relative(directory, join(entry.parentPath, entry.name)).split(sep).join('/'),
        )
        .sort(),
  };
}

/** The CLI's (and Lambda's) `s3://hist/team/`, through the routing store, over the in-memory S3 client. */
function s3Rig(): IHistoryRig {
  const client = new InMemoryS3ObjectClient();
  return {
    store: new RoutingRunHistoryStore('s3://hist/team/', { s3Client: client }),
    keys: () => [...client.objects.keys()].map((key) => key.slice('hist/team/'.length)).sort(),
  };
}

/** The Workers runner's R2 binding, kept at the bucket's root as its entry builds it. */
function r2Rig(): IHistoryRig {
  const bucket = new InMemoryR2Bucket();
  return {
    store: new R2RunHistoryStore(bucket, ''),
    keys: () => [...bucket.objects.keys()].sort(),
  };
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

/** Records one run at one location, as the persistence hook will. */
async function recordRun(
  store: IRunHistoryStore,
  location: string,
  startedAt: string,
  check: IMonitorCheckResult,
): Promise<string[]> {
  const diagnostics = await new RunHistoryService().record(
    { report: report(startedAt, check), runId: 'r1', location, deliveries: [], heartbeat: null },
    { store, history: 'history', keepDays: 30, redactionSet: { secrets: [] } },
  );
  return diagnostics.map(({ code }) => code);
}

describe('RoutingRunHistoryStore (F48 M17, task 1213)', () => {
  it('keeps an s3:// history in S3 under its prefix, and any other value on disk', async () => {
    const s3 = s3Rig();
    const file = fileRig();
    await recordRun(s3.store, 'eu-west', '2026-12-18T10:00:00.000Z', passedCheck);
    await recordRun(file.store, 'eu-west', '2026-12-18T10:00:00.000Z', passedCheck);
    const keys = [
      'history/runs/eu-west/2026-12-18/2026-12-18T10-00-00.000Z-r1.json',
      'history/summary/eu-west.json',
    ];
    expect(s3.keys()).toEqual(keys);
    expect(file.keys()).toEqual(keys);
  });
});

describe.each([
  ['file', fileRig],
  ['S3', s3Rig],
  ['R2', r2Rig],
])('m17-history-acceptance (%s store, appendix §E)', (_name, build) => {
  it('m17-history-acceptance-1: a run writes a record and a summary, a second run updates it, retention deletes an old day', async () => {
    const rig = build();
    expect(await recordRun(rig.store, 'eu-west', '2026-12-01T10:00:00.000Z', failedCheck)).toEqual(
      [],
    );
    expect(rig.keys()).toEqual([
      'history/failures/eu-west/cards/2026-12-01T10-00-00.000Z-r1.json',
      'history/runs/eu-west/2026-12-01/2026-12-01T10-00-00.000Z-r1.json',
      'history/summary/eu-west.json',
    ]);

    expect(await recordRun(rig.store, 'eu-west', '2026-12-18T10:00:00.000Z', passedCheck)).toEqual(
      [],
    );
    const { summary } = await rig.store.readSummary('eu-west');
    expect(summary?.checks.map(({ recent }) => recent.map(({ status }) => status))).toEqual([
      [MonitorCheckStatus.failed, MonitorCheckStatus.passed],
    ]);
    expect(summary?.updatedAt).toBe('2026-12-18T10:00:00.900Z');

    await rig.store.prune('eu-west', '2026-12-18', 100);
    expect(rig.keys()).toEqual([
      'history/failures/eu-west/cards/2026-12-01T10-00-00.000Z-r1.json',
      'history/runs/eu-west/2026-12-18/2026-12-18T10-00-00.000Z-r1.json',
      'history/summary/eu-west.json',
    ]);
  });

  it('m17-history-acceptance-2: two locations run at once on one store and no key collides', async () => {
    const rig = build();
    const startedAt = '2026-12-18T10:00:00.000Z';
    const written = await Promise.all([
      recordRun(rig.store, 'eu-west', startedAt, failedCheck),
      recordRun(rig.store, 'us-east', startedAt, failedCheck),
    ]);
    expect(written).toEqual([[], []]);
    expect(rig.keys()).toEqual([
      'history/failures/eu-west/cards/2026-12-18T10-00-00.000Z-r1.json',
      'history/failures/us-east/cards/2026-12-18T10-00-00.000Z-r1.json',
      'history/runs/eu-west/2026-12-18/2026-12-18T10-00-00.000Z-r1.json',
      'history/runs/us-east/2026-12-18/2026-12-18T10-00-00.000Z-r1.json',
      'history/summary/eu-west.json',
      'history/summary/us-east.json',
    ]);
    const summaries = await rig.store.listSummaries();
    expect(summaries.map(({ summary }) => summary?.location)).toEqual(['eu-west', 'us-east']);
  });
});
