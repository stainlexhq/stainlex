import {
  createRunHistoryProgress,
  RunHistoryService,
  type ICheckDay,
  type ICheckDayFigures,
  type IRunHistoryStore,
} from '@stainlex/monitor';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import {
  d1DayGroupMaxChecks,
  d1DayTableSql,
  d1SummaryChunkMaxBytes,
} from '../constants/d1-statements.constant.js';
import { D1RunHistoryStore } from './d1.run-history-store.js';
import { splitCheckDay } from './d1-day-group.function.js';
import { FakeGcsServer } from './fake-gcs-server.spec-support.js';
import { createGcsClient } from './gcs.spec-support.js';
import { InMemoryR2Bucket } from './in-memory-r2.spec-support.js';
import { InMemoryS3ObjectClient } from './in-memory-s3.spec-support.js';
import { R2RunHistoryStore } from './r2.run-history-store.js';
import { RoutingRunHistoryStore } from './routing.run-history-store.js';
import { buildDetail, specLocation } from './run-history.spec-support.js';
import { SqliteD1Database } from './sqlite-d1.spec-support.js';

const cleanUps: Array<() => Promise<void>> = [];

afterEach(async () => {
  await Promise.all(cleanUps.splice(0).map((cleanUp) => cleanUp()));
});

const schema = readFileSync(
  fileURLToPath(
    new URL('../../../monitor/templates/cloudflare-monitor-d1-schema.sql', import.meta.url),
  ),
  'utf8',
);

const unusedSources = {
  s3Client: new InMemoryS3ObjectClient(),
  gcsClient: createGcsClient('http://127.0.0.1:9'),
};

/** A new store of each kind. */
const builders: Record<string, () => Promise<IRunHistoryStore>> = {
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
  D1: () => Promise.resolve(new D1RunHistoryStore(new SqliteD1Database(schema))),
};

const figuresOf = (passed: number): ICheckDayFigures => ({
  passed,
  failed: 0,
  skipped: 0,
  missed: 0,
  latencyBuckets: Array.from({ length: 16 }, (_, index) => (index === 3 ? passed : 0)),
});

/** A day of `count` checks, each with `passed` runs. */
const buildDay = (runId: string, count: number, passed = 1, prefix = 'check'): ICheckDay => ({
  schemaVersion: 1,
  countedRuns: [{ runId, write: 1 }],
  checks: Object.fromEntries(
    Array.from({ length: count }, (_, index): [string, ICheckDayFigures] => [
      `${prefix}-${String(index).padStart(6, '0')}`,
      figuresOf(passed),
    ]),
  ),
});

describe.each(Object.entries(builders))('daily files in %s (F50 task 1708)', (name, build) => {
  it('keeps a day under its location, refuses a write over a changed one, and prunes by its own limit', async () => {
    const store = await build();
    const [older, newer] = ['2026-12-28', '2026-12-29'] as const;
    expect(await store.readDay(specLocation, newer)).toEqual({
      date: newer,
      day: null,
      problem: null,
      revision: null,
      isAccessFailure: false,
    });
    const created = await store.writeDay(specLocation, newer, buildDay('r1', 2), null);
    expect(created).toMatchObject({ isWritten: true, isConflict: false });
    const read = await store.readDay(specLocation, newer);
    expect(read).toMatchObject({ day: buildDay('r1', 2), revision: created.revision });
    const next = await store.writeDay(specLocation, newer, buildDay('r2', 3), read.revision);
    expect(next.isWritten).toBe(true);
    const stale = await store.writeDay(specLocation, newer, buildDay('r3', 1), read.revision);
    expect(stale).toMatchObject({ isWritten: false, isConflict: true });
    expect((await store.readDay(specLocation, newer)).day).toEqual(buildDay('r2', 3));

    await store.writeDay(specLocation, older, buildDay('r0', 1), null);
    await store.writeDay('us-east', older, buildDay('r9', 1), null);
    const dates = async (first: string, last: string): Promise<string[]> =>
      (await store.readDays(specLocation, first, last)).map(({ date }) => date);
    expect(await dates('2026-01-01', newer)).toEqual([older, newer]);
    expect(await dates(newer, newer)).toEqual([newer]);
    await store.prune(specLocation, '2027-12-29', 0, newer);
    expect(await dates('2026-01-01', newer)).toEqual([newer]);
    expect((await store.readDay('us-east', older)).day).not.toBeNull();
  });

  // The R2 binding has no confirmed create-only write, so there the day exists before the runs race for it.
  it('counts each run once when two runs and two locations write at the same time', async () => {
    const store = await build();
    const startedAt = '2026-12-29T10:00:00.000Z';
    const writeRun = async (runId: string, location: string): Promise<void> => {
      const progress = createRunHistoryProgress();
      const checks = ['a', 'b', 'c'].map((check) => buildDetail(check, startedAt, runId).check);
      for (const finished of [1, 2, 3]) {
        await new RunHistoryService().record(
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
            location,
            deliveries: [],
            heartbeat: null,
          },
          {
            store,
            history: 'history',
            keepDays: 30,
            failureDetailKept: 100,
            clock: { now: () => new Date(startedAt) },
            redactionSet: { secrets: [] },
            progress,
            ...(finished === 3 ? {} : { partialSignal: new AbortController().signal }),
          },
        );
      }
    };
    const isRacingFromStart = name !== 'R2';
    if (!isRacingFromStart) {
      await writeRun('r0', specLocation);
    }
    await Promise.all([
      writeRun('r1', specLocation),
      writeRun('r2', specLocation),
      writeRun('r3', 'us-east'),
    ]);
    const failedOf = async (location: string): Promise<number[]> =>
      Object.values((await store.readDay(location, '2026-12-29')).day?.checks ?? {}).map(
        ({ failed }) => failed,
      );
    const runs = isRacingFromStart ? 2 : 3;
    expect(await failedOf(specLocation)).toEqual([runs, runs, runs]);
    expect(await failedOf('us-east')).toEqual([1, 1, 1]);
  });
});

describe('daily files in D1 (F50 task 1708)', () => {
  const date = '2026-12-29';

  it('keeps a day in D1 in groups of at most 200 checks and 90,000 bytes', async () => {
    const store = new D1RunHistoryStore(new SqliteD1Database(schema));
    for (const [prefix, groupCount] of [
      ['check', 3],
      ['c'.repeat(600), 4],
    ] as const) {
      const day = buildDay('r1', 450, 1440, prefix);
      const groups = splitCheckDay(day);
      expect(groups).toHaveLength(groupCount);
      for (const group of groups) {
        expect(Buffer.byteLength(group)).toBeLessThanOrEqual(d1SummaryChunkMaxBytes);
        const { checks } = JSON.parse(group) as ICheckDay;
        expect(Object.keys(checks).length).toBeLessThanOrEqual(d1DayGroupMaxChecks);
      }
      const read = await store.readDay(prefix, date);
      expect((await store.writeDay(prefix, date, day, read.revision)).isWritten).toBe(true);
      expect((await store.readDay(prefix, date)).day).toEqual(day);
    }
  });

  it('replaces all rows of a D1 day together when a check is added', async () => {
    const database = new SqliteD1Database(schema);
    const store = new D1RunHistoryStore(database);
    const rowCount = (): number =>
      database.select('SELECT groupIndex FROM _stainlex_monitor_day').length;
    const before = buildDay('r1', 400);
    const first = await store.writeDay(specLocation, date, before, null);
    expect(rowCount()).toBe(2);
    const added: ICheckDay = {
      ...before,
      countedRuns: [...before.countedRuns, { runId: 'r2', write: 1 }],
      checks: { aaa: figuresOf(1), ...before.checks },
    };
    const rowsWritten = database.rowsWritten;
    const second = await store.writeDay(specLocation, date, added, first.revision ?? null);
    expect(second.isWritten).toBe(true);
    expect(database.rowsWritten - rowsWritten).toBe(3);
    expect(rowCount()).toBe(3);
    expect((await store.readDay(specLocation, date)).day).toEqual(added);

    // A writer that read the day before that changes no row, and a day with fewer groups leaves none behind.
    const stale = await store.writeDay(specLocation, date, before, first.revision ?? null);
    expect(stale.isConflict).toBe(true);
    expect((await store.readDay(specLocation, date)).day).toEqual(added);
    const fewer = { ...buildDay('r3', 1), checks: { aaa: figuresOf(2) } };
    await store.writeDay(specLocation, date, fewer, second.revision ?? null);
    expect(rowCount()).toBe(1);
  });

  it('writes nothing when another run wrote between the read and the batch', async () => {
    const database = new SqliteD1Database(schema);
    const store = new D1RunHistoryStore(database);
    database.beforeBatch = async (): Promise<void> => {
      await store.writeDay(specLocation, date, buildDay('other', 1), null);
    };
    const mine = await store.writeDay(specLocation, date, buildDay('mine', 500), null);
    expect(mine).toMatchObject({ isWritten: false, isConflict: true });
    expect((await store.readDay(specLocation, date)).day).toEqual(buildDay('other', 1));
  });

  it('replaces a damaged day, and says a missing group is one', async () => {
    const database = new SqliteD1Database(schema);
    const store = new D1RunHistoryStore(database);
    await store.writeDay(specLocation, date, buildDay('r1', 201), null);
    database.exec('DELETE FROM _stainlex_monitor_day WHERE groupIndex = 0');
    expect((await store.readDay(specLocation, date)).problem).toBe(
      'a group of its checks is missing',
    );
    database.exec("UPDATE _stainlex_monitor_day SET groupIndex = 0, document = '{oops'");
    const damaged = await store.readDay(specLocation, date);
    expect(damaged).toMatchObject({ day: null, isAccessFailure: false });
    const healed = await store.writeDay(specLocation, date, buildDay('r2', 1), damaged.revision);
    expect(healed.isWritten).toBe(true);
  });

  it('says what to run when the database has no table for the days, and the statement makes the schema file’s', async () => {
    const database = new SqliteD1Database(
      schema.replace(/CREATE TABLE IF NOT EXISTS _stainlex_monitor_day [^;]+;/u, ''),
    );
    const store = new D1RunHistoryStore(database);
    const read = await store.readDay(specLocation, date);
    expect(read).toMatchObject({ day: null, isAccessFailure: true, isUnsupported: true });
    const statement = /--command "([^"]+)"/u.exec(read.problem ?? '')?.[1] ?? '';
    expect(statement).toBe(d1DayTableSql);
    expect(read.problem).toContain('wrangler d1 execute <database> --remote --command');
    await store.prune(specLocation, '2026-12-01', 100, '2025-11-25');

    database.exec(statement);
    expect((await store.writeDay(specLocation, date, buildDay('r1', 1), null)).isWritten).toBe(
      true,
    );
    const normalize = (sql: string): string =>
      sql.replaceAll(/\s+/gu, ' ').replaceAll(/\( | \)/gu, (mark) => mark.trim());
    expect(normalize(schema)).toContain(normalize(d1DayTableSql));
  });

  it('counts a run once when D1 kept a batch and its answer was lost', async () => {
    const database = new SqliteD1Database(schema);
    const store = new D1RunHistoryStore(database);
    database.isNextAnswerLost = true;
    const lost = await store.writeDay(specLocation, date, buildDay('r1', 1), null);
    expect(lost).toMatchObject({ isWritten: false, isConflict: false });
    expect((await store.readDay(specLocation, date)).day?.countedRuns).toEqual([
      { runId: 'r1', write: 1 },
    ]);
  });
});
