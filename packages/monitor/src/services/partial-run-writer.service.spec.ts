import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  checksEndBeforeLimitMs,
  serverlessHostTimeLimitMs,
} from '../constants/run-deadline.constant.js';
import { sameObjectWriteGapMs } from '../constants/partial-run-write.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IMonitorCheckState } from '../interfaces/i-monitor-check-state.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IRunHistorySummary } from '../interfaces/i-run-history-summary.js';
import { buildCheckFileLoader } from './check-file-loader.spec-support.js';
import { MonitorDaemonService } from './monitor-daemon.service.js';
import {
  AnsweringNetwork,
  advanceUntil,
  buildRunRequest,
  buildRunService,
  runToEnd,
  startRun,
  writeCheckDirectory,
  type ISpecAnswer,
  type ISpecRun,
} from './partial-run.spec-support.js';
import {
  SpecHost,
  VersionedHistoryStore,
  VersionedStateStore,
} from './versioned-stores.spec-support.js';

const startedAt = new Date('2026-12-29T10:00:00.000Z');
const passing: ISpecAnswer = { status: 200, afterMs: 0 };
const failing: ISpecAnswer = { status: 500, afterMs: 0 };
const secondMs = 1000;

/** A run over fresh stores, and the host that can kill it. */
interface ISpecRig extends ISpecRun {
  host: SpecHost;
  stateStore: VersionedStateStore;
  historyStore: VersionedHistoryStore;
}

/** A state entry of a check that last ran five minutes before the spec's start. */
function entryOf(name: string, overrides: Partial<IMonitorCheckState> = {}): IMonitorCheckState {
  return {
    name,
    lastRunAt: '2026-12-29T09:55:00.000Z',
    lastStatus: MonitorCheckStatus.passed,
    consecutiveFailures: 0,
    failingSince: null,
    scheduleIntervalMs: null,
    ...overrides,
  };
}

/** The entry of a check that has failed five runs in a row, which the channels know. */
const toldFailure = entryOf('a', {
  lastStatus: MonitorCheckStatus.failed,
  consecutiveFailures: 5,
  failingSince: '2026-12-29T09:30:00.000Z',
});

/** A rig whose checks answer as told, over a previous state. */
function buildRig(
  answers: Record<string, ISpecAnswer>,
  previous: IMonitorCheckState[] = [],
  directory = writeCheckDirectory(Object.keys(answers)),
): ISpecRig {
  const host = new SpecHost();
  return {
    host,
    directory,
    network: new AnsweringNetwork(host, answers),
    stateStore: new VersionedStateStore(host, previous),
    historyStore: new VersionedHistoryStore(host),
  };
}

/** Runs the rig until the host kills it at the instant given; nothing it does after that reaches a store or a channel. */
async function killAt(rig: ISpecRig, atMs: number): Promise<void> {
  void startRun(rig);
  await vi.advanceTimersByTimeAsync(atMs);
  rig.host.isKilled = true;
}

/** A new process over the stores a killed run left, one minute after its start, with other answers. */
function restart(rig: ISpecRig, answers: Record<string, ISpecAnswer>): ISpecRig {
  vi.setSystemTime(Math.max(Date.now(), rig.host.startedAtMs + 60 * secondMs));
  const next = buildRig(answers, [], rig.directory);
  Object.assign(next.stateStore.stored, rig.stateStore.stored);
  Object.assign(next.historyStore.summary, rig.historyStore.summary);
  rig.historyStore.days.forEach((stored, date) => next.historyStore.days.set(date, stored));
  next.historyStore.claims.push(...rig.historyStore.claims);
  next.historyStore.otherSummaries.push(...rig.historyStore.otherSummaries);
  return next;
}

/** The one check entry of the rig's state with the name given. */
function storedEntry(rig: ISpecRig, name: string): IMonitorCheckState | undefined {
  return rig.stateStore.state.checks.find((check) => check.name === name);
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'],
    now: startedAt,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('PartialRunWriterService (F50 task 1705)', () => {
  it('has stored the finished checks when the run is killed at 40 s', async () => {
    const rig = buildRig({
      a: failing,
      b: { status: 200, afterMs: 20 * secondMs },
      c: { status: 200, afterMs: 50 * secondMs },
    });
    await killAt(rig, 40 * secondMs);

    const { state } = rig.stateStore;
    expect(state.checks.map(({ name, lastStatus }) => [name, lastStatus])).toEqual([
      ['a', MonitorCheckStatus.failed],
      ['b', MonitorCheckStatus.passed],
    ]);
    const [record] = [...rig.historyStore.records.values()];
    expect(state.unfinishedRunId).toBe(record?.runId);
    expect(record?.isRunFinished).toBe(false);
    expect(record?.checks.map(({ name }) => name)).toEqual(['a', 'b']);
    expect(rig.historyStore.details.size).toBe(1);
    expect(rig.historyStore.summaryValue?.checks.map(({ name }) => name)).toEqual(['a', 'b']);
    expect(rig.network.firstPostAfterMs).toBeNull();
  });

  it('counts a check once after three partial writes', async () => {
    const rig = buildRig({
      a: failing,
      b: { status: 200, afterMs: 20 * secondMs },
      c: { status: 200, afterMs: 40 * secondMs },
      d: { status: 200, afterMs: 50 * secondMs },
    });
    const report = await runToEnd(startRun(rig));

    expect(rig.stateStore.script.writes.map(({ afterMs }) => afterMs).slice(0, 3)).toEqual([
      15 * secondMs,
      30 * secondMs,
      45 * secondMs,
    ]);
    expect(rig.stateStore.script.writes).toHaveLength(4);
    const summary = rig.historyStore.summaryValue;
    expect(summary?.checks.map(({ name }) => name)).toEqual(['a', 'b', 'c', 'd']);
    for (const check of summary?.checks ?? []) {
      expect(check.recent).toHaveLength(1);
    }
    const [[, day] = []] = rig.historyStore.dayValues;
    expect(Object.values(day?.checks ?? {}).map(({ passed, failed }) => [passed, failed])).toEqual([
      [0, 1],
      [1, 0],
      [1, 0],
      [1, 0],
    ]);
    expect(rig.historyStore.records.size).toBe(1);
    const [record] = [...rig.historyStore.records.values()];
    expect(record?.checks).toHaveLength(4);
    expect(record?.isRunFinished).toBeUndefined();
    expect(record?.deliveries).not.toEqual([]);
    expect(rig.historyStore.details.size).toBe(1);
    expect(rig.historyStore.prunes).toBe(1);
    expect(storedEntry(rig, 'a')).toMatchObject({ consecutiveFailures: 1 });
    expect(JSON.stringify(rig.stateStore.state)).not.toMatch(/lastTold|unfinishedRunId/u);
    expect(report.diagnostics).toEqual([]);
    expect(rig.network.eventNames).toEqual(['check.failed a']);
    expect(rig.network.slackPosts).toBe(1);
  });

  it('keeps running when a partial write fails', async () => {
    const rig = buildRig({ a: failing, b: { status: 200, afterMs: 40 * secondMs } });
    rig.stateStore.script.behaviours.push('fail', 'keep', 'keep');
    rig.historyStore.recordScript.behaviours.push('fail', 'keep', 'keep');
    const report = await runToEnd(startRun(rig));

    // Nothing new had finished at 30 s, but the write of 15 s had failed, so it was made again.
    expect(rig.stateStore.script.writes).toHaveLength(3);
    expect(report.checks.map(({ status }) => status)).toEqual([
      MonitorCheckStatus.failed,
      MonitorCheckStatus.passed,
    ]);
    expect(report.diagnostics).toEqual([]);
    expect(rig.network.eventNames).toEqual(['check.failed a']);
    expect(rig.stateStore.state.checks).toHaveLength(2);
    expect(rig.historyStore.figuresOf('a')).toMatchObject({ passed: 0, failed: 1 });
  });

  it('writes once for a run under 15 s, and not again while no other check has finished', async () => {
    const short = buildRig({ a: { status: 200, afterMs: 14 * secondMs } });
    await runToEnd(startRun(short));
    expect(short.stateStore.script.writes).toHaveLength(1);
    expect(short.historyStore.recordScript.writes).toHaveLength(1);

    const quiet = buildRig({ a: passing, b: { status: 200, afterMs: 100 * secondMs } });
    await runToEnd(startRun(quiet));
    expect(quiet.stateStore.script.writes).toHaveLength(2);
  });

  it('never starts a write while the one before it goes, nor within a second of it', async () => {
    const rig = buildRig({
      a: passing,
      b: { status: 200, afterMs: 20 * secondMs },
      c: { status: 200, afterMs: 45 * secondMs },
    });
    rig.stateStore.script.durationMs = 8 * secondMs;
    await runToEnd(startRun(rig));

    const { writes } = rig.stateStore.script;
    // 15 s to 23 s; 38 s to 46 s, over the end of the checks at 45 s; then the last, one second after it.
    expect(writes.map(({ afterMs }) => afterMs)).toEqual([
      15 * secondMs,
      38 * secondMs,
      46 * secondMs + sameObjectWriteGapMs,
    ]);
    expect(writes.every(({ inFlight }) => inFlight === 1)).toBe(true);
  });

  it('gives up a store that hangs, writes no more and still alerts in time', async () => {
    const rig = buildRig({ a: failing, b: { status: 200, afterMs: 60 * secondMs } });
    rig.stateStore.script.behaviours.push('hang');
    const report = await runToEnd(startRun(rig));

    expect(rig.stateStore.script.writes).toHaveLength(2);
    expect(rig.historyStore.recordScript.writes).toHaveLength(1);
    // The alerts follow at once: nothing waited for the store after the checks.
    expect(Date.parse(report.finishedAt)).toBe(startedAt.getTime() + 60 * secondMs);
    expect(rig.network.eventNames).toEqual(['check.failed a']);
    expect(report.diagnostics).toEqual([]);
  });

  it('starts no write after the deadline for checks, and gives up the one under way then', async () => {
    const rig = buildRig({
      a: failing,
      b: { status: 200, afterMs: 176 * secondMs },
      c: { status: 200, afterMs: 400 * secondMs },
    });
    rig.stateStore.script.behaviours.push('keep', 'hang');
    rig.request = { hostTimeLimitMs: serverlessHostTimeLimitMs };
    const report = await runToEnd(startRun(rig));

    const checksEndMs = serverlessHostTimeLimitMs - checksEndBeforeLimitMs;
    const [first, second, last] = rig.stateStore.script.writes.map(({ afterMs }) => afterMs);
    expect([first, second]).toEqual([15 * secondMs, 180 * secondMs]);
    expect(Date.parse(report.finishedAt)).toBe(startedAt.getTime() + checksEndMs);
    expect(rig.network.eventNames).toEqual(['check.failed a']);
    expect(last).toBeGreaterThanOrEqual(checksEndMs);
    expect(rig.stateStore.script.writes).toHaveLength(3);
  });

  it('makes no partial write after an interruption, and marks what it had stored as not told', async () => {
    const rig = buildRig({ a: failing, b: { status: 200, afterMs: 60 * secondMs } });
    const controller = new AbortController();
    rig.signal = controller.signal;
    const running = startRun(rig);
    await vi.advanceTimersByTimeAsync(20 * secondMs);
    controller.abort();
    await runToEnd(running);

    expect(rig.stateStore.script.writes).toHaveLength(1);
    expect(rig.network.firstPostAfterMs).toBeNull();
    expect(storedEntry(rig, 'a')?.lastTold).toBeDefined();
  });
});

describe('alerts after a run that died with its results stored (F50 task 1705)', () => {
  const hanging: ISpecAnswer = { status: 200, afterMs: 100 * secondMs };

  it('sends the first failure a killed run stored and never told, once, from when it began', async () => {
    const killed = buildRig({ a: failing, z: hanging }, [entryOf('a')]);
    await killAt(killed, 40 * secondMs);
    expect(killed.network.firstPostAfterMs).toBeNull();
    expect(storedEntry(killed, 'a')).toMatchObject({
      consecutiveFailures: 1,
      lastTold: { lastRunAt: '2026-12-29T09:55:00.000Z', consecutiveFailures: 0 },
    });

    const next = restart(killed, { a: failing, z: passing });
    await runToEnd(startRun(next));
    expect(next.network.eventNames).toEqual(['check.failed a']);
    expect(next.network.events[0]?.data.check?.failingSince).toBe(startedAt.toISOString());
    expect(storedEntry(next, 'a')).toMatchObject({
      consecutiveFailures: 2,
      failingSince: startedAt.toISOString(),
    });
    expect(storedEntry(next, 'a')?.lastTold).toBeUndefined();

    const third = restart(next, { a: failing, z: passing });
    await runToEnd(startRun(third));
    expect(third.network.eventNames).toEqual([]);
  });

  it('keeps the failure untold through a second killed run, and for a check with no entry before', async () => {
    const first = buildRig({ a: failing, z: hanging });
    await killAt(first, 40 * secondMs);
    const second = restart(first, { a: failing, z: hanging });
    await killAt(second, 40 * secondMs);
    const third = restart(second, { a: failing, z: passing });
    await runToEnd(startRun(third));

    expect(second.network.eventNames).toEqual([]);
    expect(third.network.eventNames).toEqual(['check.failed a']);
    expect(third.network.events[0]?.data.check?.failingSince).toBe(startedAt.toISOString());
  });

  it('sends the recovery a killed run stored and never told, with the outage the channels know', async () => {
    const killed = buildRig({ a: passing, z: hanging }, [toldFailure]);
    await killAt(killed, 40 * secondMs);
    const next = restart(killed, { a: passing, z: passing });
    await runToEnd(startRun(next));

    expect(next.network.eventNames).toEqual(['check.recovered a']);
    expect(next.network.events[0]?.data.check?.failingSince).toBe(toldFailure.failingSince);
    const third = restart(next, { a: passing, z: passing });
    await runToEnd(startRun(third));
    expect(third.network.eventNames).toEqual([]);
  });

  it('sends nothing when the check is back where the channels last knew it', async () => {
    const failedOnce = buildRig({ a: failing, z: hanging }, [entryOf('a')]);
    await killAt(failedOnce, 40 * secondMs);
    const passingAgain = restart(failedOnce, { a: passing, z: passing });
    await runToEnd(startRun(passingAgain));
    expect(passingAgain.network.eventNames).toEqual([]);

    const passedOnce = buildRig({ a: passing, z: hanging }, [toldFailure]);
    await killAt(passedOnce, 40 * secondMs);
    const failingAgain = restart(passedOnce, { a: failing, z: passing });
    await runToEnd(startRun(failingAgain));
    expect(failingAgain.network.eventNames).toEqual([]);
  });

  it('tells the missed runs a killed run found, and counts them in one day only once', async () => {
    const everyMinute = writeCheckDirectory(['a', 'z'], ['schedule: { every: 1m }']);
    const killed = buildRig({ a: passing, z: hanging }, [entryOf('a')], everyMinute);
    await killAt(killed, 40 * secondMs);
    expect(killed.historyStore.figuresOf('a')).toMatchObject({ passed: 1, missed: 0 });
    const next = restart(killed, { a: passing, z: passing });
    await runToEnd(startRun(next));

    expect(next.network.eventNames).toEqual(['check.missedRuns a']);
    expect(next.network.events[0]?.data.check?.missedRuns).toBe(5);
    expect(next.historyStore.figuresOf('a')).toMatchObject({ passed: 2, missed: 5 });
  });

  it('makes a check with an untold change due at once, not after its whole interval', async () => {
    const hourly = writeCheckDirectory(['a', 'b', 'z'], ['schedule: { every: 1h }']);
    const killed = buildRig({ a: failing, b: passing, z: hanging }, [], hourly);
    await killAt(killed, 40 * secondMs);
    const next = restart(killed, { a: failing, b: passing, z: passing });
    next.request = { isDueOnly: true };
    const report = await runToEnd(startRun(next));

    expect(report.checks.map(({ name }) => name)).toEqual(['a', 'z']);
    expect(next.network.eventNames).toEqual(['check.failed a']);
  });

  it('leaves a daemon stopped in the middle of a run with no report, and tells the change after its restart', async () => {
    const hourly = writeCheckDirectory(['a', 'z'], ['schedule: { every: 1h }']);
    const stopped = buildRig({ a: failing, z: hanging }, [], hourly);
    const reports: IMonitorRunReport[] = [];
    const runDaemonUntil = async (rig: ISpecRig, isDone: () => boolean): Promise<void> => {
      const controller = new AbortController();
      const { service, parts } = buildRunService(rig);
      const daemon = new MonitorDaemonService(service, buildCheckFileLoader(), parts);
      const listener = {
        onRun: (report: IMonitorRunReport): void => void reports.push(report),
        onPassFailed: (message: string): void => {
          throw new Error(message);
        },
        onHeartbeatFailed: (): void => undefined,
      };
      const running = daemon.run(buildRunRequest(rig), listener, controller.signal);
      await advanceUntil(isDone);
      controller.abort();
      await runToEnd(running);
    };
    await runDaemonUntil(stopped, () => stopped.stateStore.state.checks.length > 0);
    expect(storedEntry(stopped, 'a')?.lastTold).toBeDefined();
    expect(reports).toEqual([]);

    const next = restart(stopped, { a: failing, z: passing });
    await runDaemonUntil(next, () => reports.length > 0);
    expect(reports).toHaveLength(1);
    expect(next.network.eventNames).toEqual(['check.failed a']);
  });

  it.each(['state', 'record', 'summary', 'daily file'] as const)(
    'repeats no alert and counts no run twice when the answer to a partial write of the %s was lost',
    async (document) => {
      const rig = buildRig({ a: failing, z: { status: 200, afterMs: 20 * secondMs } });
      const scripts = {
        state: rig.stateStore.script,
        record: rig.historyStore.recordScript,
        summary: rig.historyStore.summaryScript,
        'daily file': rig.historyStore.dayScript,
      };
      scripts[document].behaviours.push('loseAnswer');
      const report = await runToEnd(startRun(rig));
      expect(report.diagnostics).toEqual([]);
      expect(rig.network.eventNames).toEqual(['check.failed a']);
      expect(rig.stateStore.state.unfinishedRunId).toBeUndefined();

      const next = restart(rig, { a: failing, z: passing });
      await runToEnd(startRun(next));
      expect(next.network.eventNames).toEqual([]);
      expect(next.historyStore.figuresOf('a')).toMatchObject({ failed: 2 });
    },
  );

  it('leaves the state another run wrote, stops writing and reports the conflict at its end', async () => {
    const rig = buildRig({ a: passing, z: { status: 200, afterMs: 50 * secondMs } });
    const running = startRun(rig);
    await vi.advanceTimersByTimeAsync(10 * secondMs);
    const other = new VersionedStateStore(rig.host, [entryOf('other')]).stored.text ?? '';
    rig.stateStore.stored.replace(other, rig.stateStore.stored.revision);
    const report = await runToEnd(running);

    expect(rig.stateStore.script.writes).toHaveLength(2);
    expect(rig.stateStore.state.checks.map(({ name }) => name)).toEqual(['other']);
    expect(report.diagnostics.map(({ code }) => code)).toEqual(['Monitor/StateConflict']);
  });

  it('claims nothing for the quorum before the run ends, and the next run claims and alerts', async () => {
    const quorum = writeCheckDirectory(
      ['a', 'z'],
      ['schedule: { every: 1m }'],
      ['quorum: { minFailingLocations: 2 }'],
    );
    const killed = buildRig({ a: failing, z: hanging }, [], quorum);
    const otherLocation: IRunHistorySummary = {
      schemaVersion: 1,
      location: 'eu-west',
      updatedAt: startedAt.toISOString(),
      checks: [
        {
          name: 'a',
          recent: [
            {
              startedAt: startedAt.toISOString(),
              status: MonitorCheckStatus.failed,
              durationMs: 1,
            },
          ],
          days: [],
          lastFailure: null,
          openClaim: null,
        },
      ],
    };
    killed.historyStore.otherSummaries.push(otherLocation);
    await killAt(killed, 40 * secondMs);
    expect(killed.historyStore.claims).toEqual([]);

    const next = restart(killed, { a: failing, z: passing });
    await runToEnd(startRun(next));
    expect(next.historyStore.claims).toHaveLength(1);
    expect(next.network.eventNames).toEqual(['check.failed a']);
  });
});
