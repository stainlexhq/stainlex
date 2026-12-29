import { type IStatusFeed, parseStatusFeedText, toStatusFeedText } from '@stainlex/monitor';

import { MonitorCheckStatus } from '../../../monitor/src/enums/monitor-check-status.enum.js';
import { MonitorStepStatus } from '../../../monitor/src/enums/monitor-step-status.enum.js';
import type { ILoadedSchedule } from '../../../monitor/src/interfaces/i-loaded-schedule.js';
import type { IMonitorCheckResult } from '../../../monitor/src/interfaces/i-monitor-check-result.js';
import type { IMonitorState } from '../../../monitor/src/interfaces/i-monitor-state.js';
import { CheckTransitionService } from '../../../monitor/src/services/check-transition.service.js';
import { emptyMonitorState } from '../../../monitor/src/services/monitor-state-text.function.js';
import { OutageLogService } from '../../../monitor/src/services/outage-log.service.js';
import { RunReportService } from '../../../monitor/src/services/run-report.service.js';
import { StatusFeedService } from '../../../monitor/src/services/status-feed.service.js';

const minuteMs = 60_000;

/** How a run ends: passed, failed, slow, skipped or cut off, as the feed's own letters. */
export type RunLetter = 'p' | 'f' | 's' | 'k' | 'n';

const statusByLetter: Readonly<Record<RunLetter, MonitorCheckStatus>> = {
  p: MonitorCheckStatus.passed,
  f: MonitorCheckStatus.failed,
  s: MonitorCheckStatus.failed,
  k: MonitorCheckStatus.skipped,
  n: MonitorCheckStatus.notRun,
};

/** What a {@link FeedRecorder} records from. */
export interface IFeedRecorderOptions {
  /** Where the runs run. */
  location?: string;
  /** How often the runner starts one. */
  intervalMs?: number;
  /** `quorum.minFailingLocations` of the monitor. */
  minFailingLocations?: number;
  /**
   * The schedules of the checks, by name; without them each runs with every run. An empty map makes the feeds of a monitor
   * that does not say when its next run is due.
   */
  schedules?: ReadonlyMap<string, ILoadedSchedule>;
}

/** @returns what a run found out about a check. */
function buildResult(name: string, letter: RunLetter): IMonitorCheckResult {
  const isFailed = letter === 'f' || letter === 's';
  const status = isFailed ? MonitorStepStatus.failed : MonitorStepStatus.passed;
  const [description, expected] =
    letter === 's' ? ['responseTime less than 800', 'less than 800'] : ['status equals 200', '200'];
  return {
    ...{ name, file: `${name}.monitor.yml`, status: statusByLetter[letter] },
    ...{ attempts: 1, maxAttempts: 1, durationMs: 900, recovered: false },
    ...{ missedRuns: 0, overlapSkipped: 0 },
    steps: [
      {
        ...{ index: 1, label: 'GET /', status, failure: null, response: null },
        request: { method: 'GET', url: 'https://api.example.com/v1' },
        assertions: [{ description, status, expected, actual: '900' }],
        ...{ extracted: [], logLines: [], scriptsRun: 0, scriptsPassed: 0 },
      },
    ],
  };
}

/** Makes runs of a monitor by the monitor's own code, so that a spec reads the very feeds it would read. */
export class FeedRecorder {
  private feed: IStatusFeed | null = null;

  private state: IMonitorState = emptyMonitorState();

  private readonly options: IFeedRecorderOptions &
    Required<Omit<IFeedRecorderOptions, 'schedules'>>;

  /** @param options - what is not as usual: one location, a run a minute, no quorum. */
  constructor(options: IFeedRecorderOptions = {}) {
    this.options = {
      ...{ location: 'default', intervalMs: minuteMs, minFailingLocations: 1 },
      ...options,
    };
  }

  /**
   * Makes one run.
   *
   * @param atMs - when it starts, in milliseconds since 1970.
   * @param letters - how each check of the monitor ends, by name.
   * @param restingNames - the checks that the monitor has too, and that are not due.
   * @returns the feed it writes, read back from its text.
   */
  run(
    atMs: number,
    letters: Readonly<Record<string, RunLetter>>,
    restingNames: readonly string[] = [],
  ): IStatusFeed {
    const { location, intervalMs, minFailingLocations, schedules } = this.options;
    const now = new Date(atMs);
    const results = Object.entries(letters).map(([name, letter]) => buildResult(name, letter));
    const intervals = results.map(({ name }) => ({ checkName: name, intervalMs }));
    // A run that was cut off leaves the check as it was, as the monitor's own state does.
    const input = {
      ...{ previous: this.state, results, now },
      ...{ runnerIntervalMs: intervalMs, intervals },
    };
    const transitions = new CheckTransitionService();
    this.state = new OutageLogService().recordOutages(
      transitions.toNextState(this.state, results, now, intervals),
      input,
      transitions.computeTransitions(input),
    );
    const everyRun = new Map(
      results.map(({ name }) => [name, { everyMs: intervalMs, cron: null }]),
    );
    const report = new RunReportService().buildReport({
      ...{ label: 'nightly', startedAt: now, finishedAt: now, results },
      ...{ notifications: [], diagnostics: [] },
    });
    const feed = new StatusFeedService().buildFeed(this.feed, {
      ...{ report, runId: `r${String(atMs)}`, location, nextState: this.state },
      isStateUnreadable: false,
      loadedCheckNames: [...results.map(({ name }) => name), ...restingNames],
      ...{ minFailingLocations, runnerIntervalMs: intervalMs, redactionSet: { secrets: [] } },
      ...{ writtenAt: now, isRunFinished: true, schedulesByCheck: schedules ?? everyRun },
    });
    this.feed = feed;
    const read = parseStatusFeedText(toStatusFeedText(feed), location);
    if (read.feed === null) throw new Error(`the monitor's feed ${String(read.problem)}`);
    return read.feed;
  }

  /**
   * Makes runs of one check, one interval apart.
   *
   * @param startMs - when the first one starts.
   * @param letters - how each ends.
   * @param checkName - the check.
   * @returns the feed after each run.
   */
  runEach(startMs: number, letters: string, checkName = 'payments'): IStatusFeed[] {
    return [...letters].map((letter, index) =>
      this.run(startMs + index * this.options.intervalMs, { [checkName]: letter as RunLetter }),
    );
  }
}

/** A feed as it was written at one minute. */
export interface IRecordedFeed {
  /** The minute, counted from the start of the recording. */
  minute: number;
  /** The feed. */
  feed: IStatusFeed;
}

/** When every recording starts. */
export const recordingStartMs = Date.parse('2026-12-29T10:00:00.000Z');

/** Records the check `payments`, a run a minute. A space is a minute without a run: the monitor is silent. */
function record(letters: string): IRecordedFeed[] {
  const recorder = new FeedRecorder();
  return [...letters].flatMap((letter, minute) =>
    letter === ' '
      ? []
      : recorder
          .runEach(recordingStartMs + minute * minuteMs, letter)
          .map((feed) => ({ minute, feed })),
  );
}

/** The recorded feeds of design part 3 §19, for the rules here and for the drafts of task 1764. */
export const recordedFeeds = {
  /** Ten good minutes, 20 minutes of failure, and 15 good ones. */
  outage: record(`${'p'.repeat(10)}${'f'.repeat(20)}${'p'.repeat(15)}`),
  /** Ten good minutes, then two hours in which every other run fails. */
  everyOtherRun: record(`${'p'.repeat(10)}${'fp'.repeat(60)}`),
  /** Fails from minute 10 for an hour: longer than a maintenance from minute 5 to 35 that did not help. */
  outlastsMaintenance: record(`${'p'.repeat(10)}${'f'.repeat(60)}${'p'.repeat(15)}`),
  /** Fails from minute 10, is silent from minute 20 to 49, and comes back with passes. */
  quietAndBack: record(`${'p'.repeat(10)}${'f'.repeat(10)}${' '.repeat(30)}${'p'.repeat(15)}`),
};
