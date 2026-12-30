import {
  createRunHistoryProgress,
  FileRunHistoryStore,
  GlobalClock,
  MonitorCheckStatus,
  GlobalTimer,
  RunHistoryService,
  type IRunHistoryStore,
} from '@stainlex/monitor';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { D1RunHistoryStore } from './d1.run-history-store.js';
import { FakeGcsServer } from './fake-gcs-server.spec-support.js';
import { GcsRunHistoryStore } from './gcs.run-history-store.js';
import { createGcsClient } from './gcs.spec-support.js';
import { InMemoryD1HistoryDatabase } from './in-memory-d1-history.spec-support.js';
import { InMemoryR2Bucket } from './in-memory-r2.spec-support.js';
import { InMemoryS3ObjectClient } from './in-memory-s3.spec-support.js';
import { R2RunHistoryStore } from './r2.run-history-store.js';
import { buildDetail, specLocation } from './run-history.spec-support.js';
import { S3RunHistoryStore } from './s3.run-history-store.js';

/** A store and the texts of the run records it holds. */
interface IRecordRig {
  store: IRunHistoryStore;
  readRecords: () => Promise<string[]>;
}

const cleanUps: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(cleanUps.splice(0).map((cleanUp) => cleanUp()));
});

/** The texts under `history/runs/`, from objects by key. */
const recordsOf = (objects: ReadonlyMap<string, string>): string[] =>
  [...objects].filter(([key]) => key.includes('history/runs/')).map(([, text]) => text);

const rigs: ReadonlyArray<[string, () => Promise<IRecordRig>]> = Object.entries({
  S3: () => {
    const client = new InMemoryS3ObjectClient();
    return Promise.resolve({
      store: new S3RunHistoryStore(client, { bucket: 'hist', key: 'monitor' }),
      readRecords: () => Promise.resolve(recordsOf(client.objects)),
    });
  },
  R2: () => {
    const bucket = new InMemoryR2Bucket();
    return Promise.resolve({
      store: new R2RunHistoryStore(bucket, 'monitor/'),
      readRecords: () => Promise.resolve(recordsOf(bucket.objects)),
    });
  },
  'Cloud Storage': async () => {
    const server = new FakeGcsServer();
    const origin = await server.start();
    cleanUps.push(() => server.stop());
    return {
      store: new GcsRunHistoryStore(createGcsClient(origin), 'gs://hist/monitor'),
      readRecords: () =>
        Promise.resolve(
          server
            .namesUnder('hist', 'monitor/history/runs/')
            .map((name) => server.textOf('hist', name) ?? ''),
        ),
    };
  },
  D1: () => {
    const database = new InMemoryD1HistoryDatabase();
    return Promise.resolve({
      store: new D1RunHistoryStore(database),
      readRecords: () => Promise.resolve(database.runs.map(({ document }) => document)),
    });
  },
  file: async () => {
    const directory = await mkdtemp(join(tmpdir(), 'stainlex-partial-'));
    cleanUps.push(() => rm(directory, { recursive: true, force: true }));
    const runs = join(directory, 'history', 'runs');
    return {
      store: new FileRunHistoryStore(directory),
      readRecords: async (): Promise<string[]> => {
        const names = await readdir(runs, { recursive: true });
        const files = names.filter((name) => name.endsWith('.json'));
        return Promise.all(files.map((name) => readFile(join(runs, name), 'utf8')));
      },
    };
  },
});

describe('a run that writes its history while its checks go (F50 task 1705)', () => {
  it.each(rigs)(
    'keeps one record and counts each run once after two partial writes, in %s',
    async (_name, buildRig) => {
      const { store, readRecords } = await buildRig();
      const service = new RunHistoryService();
      const writeRun = async (startedAt: string, runId: string): Promise<void> => {
        const progress = createRunHistoryProgress();
        const checks = ['a', 'b', 'c'].map((check) => buildDetail(check, startedAt, runId).check);
        for (const finished of [1, 2, 3]) {
          const warnings = await service.record(
            {
              report: {
                schemaVersion: 1,
                label: 'nightly',
                startedAt,
                finishedAt: startedAt,
                isFailing: true,
                checks: checks.slice(0, finished),
                notifications: [],
                diagnostics: [],
              },
              runId,
              location: specLocation,
              deliveries: [],
              heartbeat: null,
            },
            {
              store,
              history: 'history',
              keepDays: 30,
              failureDetailKept: 100,
              clock: new GlobalClock(),
              timer: new GlobalTimer(),
              redactionSet: { secrets: [] },
              progress,
              ...(finished === 3 ? {} : { partialSignal: new AbortController().signal }),
            },
          );
          expect(warnings).toEqual([]);
        }
      };
      await writeRun(new Date().toISOString(), 'r1');
      await writeRun(new Date(Date.now() + 1).toISOString(), 'r2');

      const { summary } = await store.readSummary(specLocation);
      expect(summary?.checks.map((check) => check.recent.length)).toEqual([2, 2, 2]);
      for (const check of summary?.checks ?? []) {
        expect(check.recent.every(({ status }) => status === MonitorCheckStatus.failed)).toBe(true);
      }
      // The two runs may start on two days, so every day counts.
      const days = await store.readDays(specLocation, '2000-01-01', '9999-12-31');
      for (const name of ['a', 'b', 'c']) {
        const failed = days.map(({ day }) => day?.checks[name]?.failed ?? 0);
        expect(failed.reduce((sum, count) => sum + count, 0)).toBe(2);
      }
      const records = await readRecords();
      expect(records).toHaveLength(2);
      expect(records.every((text) => !text.includes('isRunFinished'))).toBe(true);
      expect(await store.readFailureDetails(specLocation, 'a', 10)).toHaveLength(2);
    },
  );
});
