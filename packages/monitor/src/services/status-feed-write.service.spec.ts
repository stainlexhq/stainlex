import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StatusFeedState } from '../enums/status-feed-state.enum.js';
import type { IStatusFeed } from '../interfaces/i-status-feed.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import {
  AnsweringNetwork,
  runToEnd,
  startRun,
  writeCheckDirectory,
  type ISpecAnswer,
  type ISpecRun,
} from './partial-run.spec-support.js';
import { toStatusFeedText } from './status-feed-text.function.js';
import {
  SpecHost,
  VersionedHistoryStore,
  VersionedStateStore,
} from './versioned-stores.spec-support.js';

const startedAt = new Date('2026-12-29T10:00:00.000Z');
const secondMs = 1000;
const passing: ISpecAnswer = { status: 200, afterMs: 0 };
const failing: ISpecAnswer = { status: 500, afterMs: 0 };

/** A run over stores held in memory, and the host that can kill it. */
interface ISpecRig extends ISpecRun {
  host: SpecHost;
  stateStore: VersionedStateStore;
  historyStore: VersionedHistoryStore;
}

function buildRig(answers: Record<string, ISpecAnswer>, settings: string[] = []): ISpecRig {
  const host = new SpecHost();
  return {
    host,
    directory: writeCheckDirectory(Object.keys(answers), ['schedule: { every: 1m }'], settings),
    network: new AnsweringNetwork(host, answers),
    stateStore: new VersionedStateStore(host),
    historyStore: new VersionedHistoryStore(host),
  };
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

describe('StatusFeedWriteService (F50 task 1706)', () => {
  it('leaves a feed that says what failed and since when after the run was killed', async () => {
    const rig = buildRig({ a: failing, b: passing, z: { status: 200, afterMs: 100 * secondMs } });
    void startRun(rig);
    await vi.advanceTimersByTimeAsync(40 * secondMs);
    rig.host.isKilled = true;

    const { feed } = rig.historyStore;
    expect(feed?.isRunFinished).toBe(false);
    expect(feed?.hosts).toEqual(['127.0.0.1']);
    expect(Object.keys(feed?.checks ?? {})).toEqual(['a', 'b']);
    expect(feed?.checks.a).toMatchObject({
      state: StatusFeedState.failing,
      since: startedAt.toISOString(),
      intervalMs: 60_000,
    });
    expect(feed?.outages).toEqual([
      {
        check: 'a',
        startedAt: startedAt.toISOString(),
        endedAt: null,
        failedRuns: 1,
        isSlowOnly: false,
      },
    ]);
    expect(rig.stateStore.state.checks[0]?.outages).toHaveLength(1);
  });

  it('writes the feed once with each write of the run, reads it once and counts the run once', async () => {
    const rig = buildRig({ a: failing, b: { status: 200, afterMs: 20 * secondMs } }, [
      'quorum: { minFailingLocations: 2 }',
    ]);
    await runToEnd(startRun(rig));
    expect(rig.historyStore.feedScript.writes).toHaveLength(2);
    expect(rig.historyStore.feedReads).toBe(1);

    vi.setSystemTime(startedAt.getTime() + 60 * secondMs);
    await runToEnd(startRun(rig));
    const { feed } = rig.historyStore;
    expect(feed).toMatchObject({ isRunFinished: true, minFailingLocations: 2 });
    expect(feed?.checks.a).toMatchObject({ runsInState: 2, recent: 'ff' });
    expect(feed?.outages).toMatchObject([{ failedRuns: 2 }]);
    // From the schedule in the check's own file: five minutes after its second run.
    expect(feed?.checks.a?.nextRunBy).toBe('2026-12-29T10:06:00.000Z');
    expect(Date.parse(feed?.nextRunBy ?? '')).toBe(Date.parse(feed?.writtenAt ?? '') + 300_000);
  });

  it('warns and goes on when the feed cannot be written or read, and tries again', async () => {
    const unwritable = buildRig({ a: passing });
    unwritable.historyStore.feedScript.behaviours.push('fail', 'keep');
    const report = await runToEnd(startRun(unwritable));
    expect(report.isFailing).toBe(false);
    expect(report.diagnostics).toMatchObject([
      {
        code: 'Monitor/HistoryUnwritable',
        message: 'The status feed cannot be written: the store answered 503.',
      },
    ]);
    expect((await runToEnd(startRun(unwritable))).diagnostics).toEqual([]);

    const unreadable = buildRig({ a: passing });
    unreadable.historyStore.feedText = 'kept';
    unreadable.historyStore.feedReadFailure = 'AccessDenied';
    const { diagnostics } = await runToEnd(startRun(unreadable));
    expect(diagnostics.map(({ code }) => code)).toEqual(['Monitor/HistoryUnreadable']);
    expect(unreadable.historyStore.feedText).toBe('kept');
  });

  it('starts afresh over a feed whose content cannot be read', async () => {
    const rig = buildRig({ a: passing });
    rig.historyStore.feedText = '{"schemaVersion":2}';
    const { diagnostics } = await runToEnd(startRun(rig));
    expect(diagnostics).toMatchObject([{ code: 'Monitor/HistoryUnreadable' }]);
    expect(rig.historyStore.feed?.checks.a?.recent).toBe('p');
  });

  it('leaves the feed alone when another run has written the summary', async () => {
    const rig = buildRig({ a: passing, z: { status: 200, afterMs: 10 * secondMs } });
    vi.spyOn(rig.historyStore, 'writeSummary').mockResolvedValue({
      isWritten: false,
      problem: 'it changed',
      isConflict: true,
    });
    await runToEnd(startRun(rig));
    expect(rig.historyStore.feedScript.writes).toHaveLength(0);
  });
});

describe('FileRunHistoryStore status feed (F50 task 1706)', () => {
  it('keeps the feed under history/feed/<location>.json and tells missing from unreadable', async () => {
    vi.useRealTimers();
    const directory = mkdtempSync(join(tmpdir(), 'monitor-feed-'));
    try {
      const store = new FileRunHistoryStore(directory);
      expect(await store.readFeed('eu-west')).toEqual({
        feed: null,
        problem: null,
        isAccessFailure: false,
      });
      const feed: IStatusFeed = {
        schemaVersion: 1,
        location: 'eu-west',
        runId: 'r1',
        writtenAt: startedAt.toISOString(),
        isRunFinished: true,
        minFailingLocations: 1,
        hosts: [],
        checks: {},
        outages: [],
      };
      expect(await store.writeFeed(feed)).toMatchObject({ isWritten: true });
      const path = join(directory, 'history', 'feed', 'eu-west.json');
      expect(readFileSync(path, 'utf8')).toBe(toStatusFeedText(feed));
      expect((await store.readFeed('eu-west')).feed).toEqual(feed);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
