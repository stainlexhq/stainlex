import type { IStatusFeed } from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import { CheckProblem } from '../enums/check-problem.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { SignalState } from '../enums/signal-state.enum.js';
import type { IWatchingCheck } from '../interfaces/i-watching-check.js';
import {
  FeedRecorder,
  recordedFeeds,
  recordingStartMs,
  type RunLetter,
} from '../test-support/recorded-feeds.spec-support.js';
import { type IWatchedMinute, SignalWatch } from '../test-support/signal-watch.spec-support.js';

const { clearing, failing, passing, suspect, unknown } = SignalState;
const { degradedPerformance, majorOutage, partialOutage } = ComponentStatus;
const minuteMs = 60_000;

/** @returns the instant of a minute of the recordings. */
const at = (minute: number): number => recordingStartMs + minute * minuteMs;

/** Watches one check, a run a minute; a space is a minute in which the monitor is silent. */
function watchRuns(letters: string): SignalWatch {
  const recorder = new FeedRecorder();
  const watch = new SignalWatch();
  let feed: IStatusFeed | null = null;
  [...letters].forEach((letter, minute) => {
    if (letter !== ' ') feed = recorder.run(at(minute), { payments: letter as RunLetter });
    watch.look(minute, feed === null ? [] : [feed]);
  });
  return watch;
}

/** Watches several checks of one location; each text has one letter a minute. */
function watchChecks(
  runs: Readonly<Record<string, string>>,
  fixed: Readonly<Record<string, ComponentStatus>> = {},
): IWatchedMinute {
  const checks: IWatchingCheck[] = Object.keys(runs).map((checkName) => ({
    checkName,
    fixedStatus: fixed[checkName] ?? null,
  }));
  const recorder = new FeedRecorder();
  const watch = new SignalWatch(checks);
  const length = Math.max(...Object.values(runs).map((letters) => letters.length));
  let last: IWatchedMinute | undefined;
  for (let minute = 0; minute < length; minute += 1) {
    const letters = Object.entries(runs).map(([name, text]): [string, RunLetter] => [
      name,
      (text[minute] ?? 'p') as RunLetter,
    ]);
    const feed = recorder.run(at(minute), Object.fromEntries<RunLetter>(letters));
    last = watch.look(minute, [feed]);
  }
  if (last === undefined) throw new Error('nothing was watched');
  return last;
}

/** Watches one check at several locations; each text has one letter a minute. */
function watchLocations(minFailingLocations: number, ...runs: readonly string[]): SignalWatch {
  const recorders = runs.map(
    (_letters, index) =>
      new FeedRecorder({ location: `place-${String(index)}`, minFailingLocations }),
  );
  const watch = new SignalWatch();
  const feeds: IStatusFeed[] = [];
  const length = Math.max(...runs.map((letters) => letters.length));
  for (let minute = 0; minute < length; minute += 1) {
    recorders.forEach((recorder, index) => {
      const letter = runs[index]?.[minute] ?? ' ';
      if (letter !== ' ') {
        feeds[index] = recorder.run(at(minute), { payments: letter as RunLetter });
      }
    });
    watch.look(minute, feeds);
  }
  return watch;
}

describe('SignalStateService (F50, task 1763)', () => {
  it('confirms after two failures two minutes apart', () => {
    const everyMinute = watchRuns('pppfff');
    expect(everyMinute.listMoves()).toEqual([
      [0, passing],
      [3, suspect],
      [5, failing],
    ]);
    expect(everyMinute.minutes.at(-1)).toMatchObject({
      failingSince: at(3),
      status: majorOutage,
    });

    const slowRunner = new FeedRecorder({ intervalMs: 2 * minuteMs });
    const watch = new SignalWatch();
    slowRunner.runEach(at(0), 'pff').forEach((feed, index) => watch.look(2 * index, [feed]));
    expect(watch.listMoves()).toEqual([
      [0, passing],
      [2, suspect],
      [4, failing],
    ]);
  });

  it('is back to passing after one failure', () => {
    expect(watchRuns('ppfpp').listMoves()).toEqual([
      [0, passing],
      [2, suspect],
      [3, passing],
    ]);
  });

  it('confirms a check that fails every other run', () => {
    const watch = new SignalWatch().watch(recordedFeeds.everyOtherRun);

    const confirmed = watch.minutes.find(({ state }) => state === failing);
    // Fails at minute 10, 12, 14 and 16.
    expect(confirmed).toMatchObject({ minute: 16, failingSince: at(10), status: partialOutage });
    const later = watch.minutes.filter(({ minute }) => minute >= 16);
    expect(new Set(later.map(({ state }) => state))).toEqual(new Set([failing, clearing]));
    expect(new Set(later.map(({ failingSince }) => failingSince))).toEqual(new Set([at(10)]));
  });

  it('is clear only after five minutes and two passes', () => {
    const watch = new SignalWatch().watch(recordedFeeds.outage);
    expect(watch.listMoves()).toEqual([
      [0, passing],
      [10, suspect],
      [12, failing],
      [30, clearing],
      [35, passing],
    ]);
    expect(watch.minutes.at(-1)).toMatchObject({ failingSince: null, passingSince: at(30) });

    // A run every ten minutes: five minutes after the first pass there is only one.
    const recorder = new FeedRecorder({ intervalMs: 10 * minuteMs });
    const feeds = recorder.runEach(at(0), 'pffpp').map((feed, index) => ({
      minute: index * 10,
      feed,
    }));
    const slowWatch = new SignalWatch().watch(feeds, 45);
    expect(slowWatch.listMoves().slice(-2)).toEqual([
      [30, clearing],
      [40, passing],
    ]);
  });

  it('fails again when a run fails before the clear time is over', () => {
    expect(watchRuns('pfffpppfpppppp').listMoves()).toEqual([
      [0, passing],
      [1, suspect],
      [3, failing],
      [4, clearing],
      [7, failing],
      [8, clearing],
      [13, passing],
    ]);
  });

  it('does not count the failures of an outage that is over', () => {
    expect(watchRuns('pffffppppppfp').listMoves().slice(-3)).toEqual([
      [10, passing],
      [11, suspect],
      [12, passing],
    ]);
  });

  it('starts the clear time when a quiet feed returns', () => {
    const watch = new SignalWatch().watch(recordedFeeds.quietAndBack);
    expect(watch.listMoves()).toEqual([
      [0, passing],
      [10, suspect],
      [12, failing],
      [24, unknown],
      [50, clearing],
      [55, passing],
    ]);
    // The feed is read 20 seconds after the run, and the time counts from there.
    expect(watch.minutes[50]?.passingSince).toBe(at(50) + 20_000);
    expect(watch.minutes[50]?.failingSince).toBe(at(10));
  });

  it('does not take one good run between failures for the end after a silence', () => {
    const watch = watchRuns(`pffff${' '.repeat(10)}fppppppp`);
    const back = watch.minutes.filter(({ minute }) => minute >= 15);
    expect(back[0]?.state).toBe(failing);
    expect(back.findIndex(({ state }) => state === passing)).toBe(6);
  });

  it('loses nothing when minutes are missed', () => {
    const feeds = new FeedRecorder().runEach(at(0), 'ppppfffpppppppp');
    const seen = [3, 7, 14].map((minute): [number, IStatusFeed[]] => [
      minute,
      feeds.slice(minute, minute + 1),
    ]);
    const watch = new SignalWatch();
    seen.forEach(([minute, feed]) => watch.look(minute, feed));
    expect(watch.listMoves()).toEqual([
      [3, passing],
      [7, failing],
      [14, passing],
    ]);
    expect(watch.minutes[1]?.failingSince).toBe(at(4));
  });

  it('uses the quorum of the monitor over several locations', () => {
    const [good, bad] = ['p'.repeat(20), `pp${'f'.repeat(10)}${'p'.repeat(8)}`];

    expect(watchLocations(2, good, bad, good).listMoves()).toEqual([[0, passing]]);
    expect(watchLocations(1, good, bad, good).listMoves()[2]).toEqual([4, failing]);

    const late = `pppppp${'f'.repeat(4)}${'p'.repeat(10)}`;
    const agreed = watchLocations(2, good, bad, late);
    expect(agreed.listMoves()).toEqual([
      [0, passing],
      [6, suspect],
      [8, failing],
      // One location still fails, which is not enough.
      [10, clearing],
      [15, passing],
    ]);
    expect(agreed.minutes[8]?.failingSince).toBe(at(6));
  });

  it('gives a quiet location no vote', () => {
    const quiet = `ff${' '.repeat(10)}`;
    expect(watchLocations(1, quiet, 'p'.repeat(12)).minutes.at(-1)?.state).toBe(passing);
    // The others are too few to say that it fails, and none says that it works.
    expect(watchLocations(2, quiet, 'f'.repeat(12)).minutes.at(-1)?.state).toBe(unknown);
  });

  it('calls a component degraded when its checks are only slow', () => {
    expect(watchChecks({ api: 'ppsss', web: 'ppsss' })).toMatchObject({
      state: failing,
      status: degradedPerformance,
    });
    expect(watchChecks({ api: 'ppsss', web: 'ppppp' }).status).toBe(degradedPerformance);
    // One real failure among the runs that confirm it.
    expect(watchChecks({ api: 'ppsfs' }).status).toBe(majorOutage);
  });

  it('tells a partial outage from a major one by how many checks fail', () => {
    expect(watchChecks({ api: 'ppfff', web: 'ppfff' }).status).toBe(majorOutage);
    expect(watchChecks({ api: 'ppfff', web: 'ppppp' }).status).toBe(partialOutage);
    expect(watchChecks({ api: 'ppfff', web: 'ppsss' }).status).toBe(partialOutage);
    // Nobody knows about the other one.
    expect(watchChecks({ api: 'ppfff', web: 'ppkkk' }).status).toBe(partialOutage);
  });

  it('takes the fixed status of a check', () => {
    const fixed = { api: degradedPerformance };
    expect(watchChecks({ api: 'ppfff', web: 'ppppp' }, fixed).status).toBe(degradedPerformance);
    expect(watchChecks({ api: 'ppfff', web: 'ppfff' }, fixed).status).toBe(majorOutage);
    expect(watchChecks({ api: 'ppppp', web: 'ppppp' }, fixed).status).toBeNull();
  });

  it('leaves skipped and not-run letters out of the count', () => {
    // Four failures among the last ten runs, which are twelve with the two that do not count.
    const flapping = watchRuns('ppppfpfnpfpnf');
    expect(flapping.minutes.at(-1)).toMatchObject({ state: failing, failingSince: at(4) });
    // Runs that were cut off are no failures, and do not end a row of them.
    expect(watchRuns('ppfnnn').minutes.at(-1)?.state).toBe(suspect);
    expect(watchRuns('ppfnf').minutes.at(-1)?.state).toBe(failing);
    // Nor are they passes.
    expect(watchRuns('pfffpnnnn').minutes.at(-1)?.state).toBe(clearing);
  });

  it('does not call an outage over because its check cannot run any more', () => {
    const last = watchChecks({ api: 'pfffkkkkkkkk', web: 'pppppppppppp' });
    expect(last).toMatchObject({ state: failing, failingSince: at(1) });
    expect(last.verdicts.map(({ problem }) => problem)).toEqual([CheckProblem.skipped, null]);
  });

  it('says that a check is overdue while the others go on', () => {
    const recorder = new FeedRecorder();
    recorder.run(at(0), { payments: 'p', web: 'p' });
    const feeds = Array.from({ length: 8 }, (_run, index) =>
      recorder.run(at(index + 1), { payments: 'n', web: 'p' }),
    );
    const watch = new SignalWatch();
    feeds.forEach((feed, index) => watch.look(index + 1, [feed]));
    expect(watch.listMoves()).toEqual([
      [1, passing],
      [5, unknown],
    ]);
    expect(watch.minutes.at(-1)?.verdicts[0]?.problem).toBe(CheckProblem.overdue);
  });

  it('waits over the night for a check that rests, and not a day for a monitor that stopped', () => {
    const recorder = new FeedRecorder({
      schedules: new Map([['payments', { everyMs: null, cron: '*/5 9-16 * * *' }]]),
    });
    // The last runs of the day: 16:45 to 16:55.
    const feeds = [405, 410, 415].map((minute) => recorder.run(at(minute), { payments: 'p' }));
    const watch = new SignalWatch();
    for (let minute = 415; minute < 1405; minute += 1) watch.look(minute, feeds.slice(-1));
    // Nine o'clock is minute 1380. No run came, and after ten minutes that is a silence.
    expect(watch.listMoves()).toEqual([
      [415, passing],
      [1390, unknown],
    ]);

    // A monitor that stops during the day is not given the night.
    const stopped = new SignalWatch();
    for (let minute = 410; minute < 450; minute += 1) stopped.look(minute, feeds.slice(1, 2));
    expect(stopped.listMoves()).toEqual([
      [410, passing],
      [425, unknown],
    ]);
  });

  it('waits a week for a weekly check, and minutes for the one beside it', () => {
    const recorder = new FeedRecorder({
      schedules: new Map([
        ['payments', { everyMs: minuteMs, cron: null }],
        ['weekly', { everyMs: null, cron: '0 10 * * 2' }],
      ]),
    });
    recorder.run(at(0), { payments: 'p', weekly: 'p' });
    const day = 24 * 60;
    const checks = ['payments', 'weekly'].map((checkName) => ({ checkName, fixedStatus: null }));
    const later = recorder.run(at(6 * day), { payments: 'p' }, ['weekly']);
    const watch = new SignalWatch(checks);
    expect(watch.look(6 * day, [later]).verdicts.map(({ problem }) => problem)).toEqual([
      null,
      null,
    ]);
    // The whole monitor is silent as soon as the minute check is.
    const silent = watch.look(6 * day + 5, [later]);
    expect(silent.state).toBe(unknown);
    expect(silent.verdicts.map(({ problem }) => problem)).toEqual([
      CheckProblem.feedQuiet,
      CheckProblem.feedQuiet,
    ]);

    // A week and two hours after its run it is overdue, although the monitor works.
    const late = recorder.run(at(7 * day + 120), { payments: 'p' }, ['weekly']);
    expect(watch.look(7 * day + 120, [late]).verdicts[1]?.problem).toBe(CheckProblem.overdue);
  });

  it('goes by three intervals for a feed that does not say when its next run is due', () => {
    const recorder = new FeedRecorder({ intervalMs: 10 * minuteMs, schedules: new Map() });
    const [feed] = recorder.runEach(at(0), 'p');
    if (feed === undefined) throw new Error('no feed');
    expect(feed).not.toHaveProperty('nextRunBy');
    const watch = new SignalWatch();
    expect(watch.look(29, [feed]).state).toBe(passing);
    expect(watch.look(30, [feed]).state).toBe(unknown);
  });

  it('takes a feed from a time to come for a quiet one', () => {
    const [feed] = new FeedRecorder().runEach(at(30), 'p');
    const watch = new SignalWatch();
    expect(watch.look(10, feed === undefined ? [] : [feed]).state).toBe(unknown);
    expect(watch.look(27, feed === undefined ? [] : [feed]).state).toBe(passing);
  });

  it('says that no feed has a check that was removed', () => {
    const [feed] = new FeedRecorder().runEach(at(0), 'p', 'another');
    const { state, verdicts } = new SignalWatch().look(0, feed === undefined ? [] : [feed]);
    expect(state).toBe(unknown);
    expect(verdicts[0]?.problem).toBe(CheckProblem.missing);
  });
});
