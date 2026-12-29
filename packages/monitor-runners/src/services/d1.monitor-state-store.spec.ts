import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  AjvCompilingValidatorSource,
  JsonFileMonitorStateStore,
  MonitorCheckStatus,
  toMonitorStateText,
  type IMonitorState,
} from '@stainlex/monitor';
import { afterEach, describe, expect, it } from 'vitest';

import { D1MonitorStateStore } from './d1.monitor-state-store.js';
import { D1RunLease } from './d1.run-lease.js';
import { InMemoryD1Database } from './in-memory-d1.spec-support.js';

const now = new Date('2026-12-12T10:00:00.000Z');

function buildState(checkCount: number): IMonitorState {
  return {
    schemaVersion: 1,
    checks: Array.from({ length: checkCount }, (_unused, index) => ({
      name: `check-${index}`,
      lastRunAt: now.toISOString(),
      lastStatus: MonitorCheckStatus.passed,
      consecutiveFailures: 0,
      failingSince: null,
      scheduleIntervalMs: 60_000,
    })),
  };
}

function buildStore(database: InMemoryD1Database): D1MonitorStateStore {
  return new D1MonitorStateStore(database, new AjvCompilingValidatorSource(), { now: () => now });
}

const directories: string[] = [];

const unsortedState: IMonitorState = {
  schemaVersion: 1,
  checks: [
    {
      scheduleIntervalMs: 60_000,
      failingSince: null,
      consecutiveFailures: 0,
      lastStatus: MonitorCheckStatus.passed,
      lastRunAt: now.toISOString(),
      name: 'zeta',
    },
    {
      name: 'alpha',
      lastRunAt: now.toISOString(),
      lastStatus: MonitorCheckStatus.passed,
      consecutiveFailures: 0,
      failingSince: null,
      scheduleIntervalMs: 60_000,
    },
  ],
};

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe('D1MonitorStateStore', () => {
  it('writes the same bytes as the file store', async () => {
    const database = new InMemoryD1Database();
    const directory = await mkdtemp(join(tmpdir(), 'd1-state-'));
    directories.push(directory);
    const filePath = join(directory, 'state.json');

    await buildStore(database).write('monitor-state.json', unsortedState, null);
    await new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()).write(
      filePath,
      unsortedState,
      null,
    );

    expect(database.document).toBe(toMonitorStateText(unsortedState));
    expect(database.document).toBe(await readFile(filePath, 'utf8'));
  });

  it('reads a row that is not JSON as empty state without echoing it', async () => {
    const database = new InMemoryD1Database();
    database.document = 'secret-body-text';

    const read = await buildStore(database).read('monitor-state.json');

    expect(read.problem).toBe('it is not valid JSON');
    expect(read.problem).not.toContain('secret-body-text');
    expect(read.isAccessFailure).toBeUndefined();
  });

  it('flags an access failure when D1 cannot be read', async () => {
    const database = new InMemoryD1Database();
    database.isFailingReads = true;

    const read = await buildStore(database).read('monitor-state.json');

    expect(read).toEqual({
      state: { schemaVersion: 1, checks: [] },
      problem: 'D1_ERROR: unavailable',
      revision: null,
      isAccessFailure: true,
    });
  });

  it('reads a missing object as empty state with no problem', async () => {
    const read = await buildStore(new InMemoryD1Database()).read('monitor-state.json');

    expect(read).toEqual({
      state: { schemaVersion: 1, checks: [] },
      problem: null,
      revision: null,
    });
  });

  it('writes what it reads back', async () => {
    const store = buildStore(new InMemoryD1Database());
    const written = await store.write('monitor-state.json', buildState(2), null);

    expect(written).toEqual({ isWritten: true, problem: null, isConflict: false });
    expect((await store.read('monitor-state.json')).state).toEqual(buildState(2));
  });

  it('keeps a state of 119 KB, which 500 outages of 150 checks make, as one bound value (F50 task 1707)', async () => {
    const database = new InMemoryD1Database();
    const [first, ...others] = buildState(150).checks;
    const outages = Array.from({ length: 500 }, () => ({
      startedAt: now.toISOString(),
      endedAt: now.toISOString(),
      failedRuns: 1,
      isSlowOnly: false,
    }));
    const state: IMonitorState = {
      schemaVersion: 1,
      checks: first === undefined ? [] : [{ ...first, outages }, ...others],
    };
    const store = buildStore(database);

    expect((await store.write('monitor-state.json', state, null)).isWritten).toBe(true);

    expect(Buffer.byteLength(database.document ?? '')).toBeGreaterThan(119_000);
    expect(toMonitorStateText((await store.read('monitor-state.json')).state)).toBe(
      toMonitorStateText(state),
    );
    expect(database.rowsWritten).toBe(1);
  });

  it('answers not written when a value is over what D1 takes', async () => {
    const [first] = buildState(1).checks;
    const checks = first === undefined ? [] : [{ ...first, name: 'x'.repeat(2_000_001) }];
    const store = buildStore(new InMemoryD1Database());
    expect(await store.write('monitor-state.json', { schemaVersion: 1, checks }, null)).toEqual({
      isWritten: false,
      problem: 'D1_ERROR: string or blob too big: SQLITE_TOOBIG',
      isConflict: false,
    });
  });

  it('reads a row that does not match the state format as empty state with a problem', async () => {
    const database = new InMemoryD1Database();
    database.document = '{"schemaVersion":2}';

    const read = await buildStore(database).read('monitor-state.json');

    expect(read.state.checks).toEqual([]);
    expect(read.problem).toContain('does not match the state format');
    expect(read.isAccessFailure).toBeUndefined();
  });

  it('answers not written, never a conflict, when D1 rejects the write', async () => {
    const database = new InMemoryD1Database();
    database.isFailingWrites = true;

    const written = await buildStore(database).write('monitor-state.json', buildState(1), null);

    expect(written).toEqual({
      isWritten: false,
      problem: 'D1_ERROR: unavailable',
      isConflict: false,
    });
  });

  it.each([1, 50])(
    'writes 3 rows per run whatever the check count (%i checks)',
    async (checkCount) => {
      const database = new InMemoryD1Database();
      const lease = new D1RunLease(database);
      const store = buildStore(database);

      await lease.take('run-a', now);
      await store.read('monitor-state.json');
      await store.write('monitor-state.json', buildState(checkCount), null);
      await lease.giveBack('run-a');

      expect(database.rowsWritten).toBe(3);
    },
  );
});
