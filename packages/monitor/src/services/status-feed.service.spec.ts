import { describe, expect, it } from 'vitest';

import { outagesKept } from '../constants/outage-log.constant.js';
import { statusFeedHostsKept } from '../constants/status-feed.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import { StatusFeedState } from '../enums/status-feed-state.enum.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IRunReportInput } from '../interfaces/i-run-report-input.js';
import type { IStatusFeed } from '../interfaces/i-status-feed.js';
import type { IStatusFeedSource } from '../interfaces/i-status-feed-source.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { CheckTransitionService } from './check-transition.service.js';
import { emptyMonitorState } from './monitor-state-text.function.js';
import { OutageLogService } from './outage-log.service.js';
import { RunReportService } from './run-report.service.js';
import { StatusFeedService } from './status-feed.service.js';
import { parseStatusFeedText, toStatusFeedText } from './status-feed-text.function.js';

const { passed, failed, skipped, notRun } = MonitorCheckStatus;
const minuteMs = 60_000;
const origin = Date.parse('2026-12-29T10:00:00.000Z');
const service = new StatusFeedService();

/** The instant some minutes after the origin. */
const at = (minute: number): string => new Date(origin + minute * minuteMs).toISOString();

/** A check's result: `slow` fails its response-time assertion only. */
function result(
  status: MonitorCheckStatus | 'slow',
  name = 'a',
  url = 'https://api.example.com/v1',
): IMonitorCheckResult {
  const isFailed = status === failed || status === 'slow';
  const description = status === 'slow' ? 'responseTime less than 800' : 'status equals 200';
  return {
    name,
    file: `${name}.monitor.yml`,
    status: status === 'slow' ? failed : status,
    attempts: 1,
    maxAttempts: 1,
    durationMs: 900,
    steps: [
      {
        index: 1,
        label: 'GET /',
        status: isFailed ? MonitorStepStatus.failed : MonitorStepStatus.passed,
        failure: null,
        request: { method: 'GET', url },
        response: null,
        assertions: [
          {
            description,
            status: isFailed ? MonitorStepStatus.failed : MonitorStepStatus.passed,
            expected: description.slice(description.indexOf(' ') + 1),
            actual: '900',
          },
        ],
        extracted: [],
        logLines: [],
        scriptsRun: 0,
        scriptsPassed: 0,
      },
    ],
    recovered: false,
    missedRuns: 0,
    overlapSkipped: 0,
  };
}

/** One location's runs, a minute apart, each folded into the state and the feed as a run does. */
class SpecMonitor {
  feed: IStatusFeed | null = null;

  state: IMonitorState = emptyMonitorState();

  minute = 0;

  /** Makes one run of the results, with what the spec changes in the feed's source. */
  run(results: IMonitorCheckResult[], changes: Partial<IStatusFeedSource> = {}): IStatusFeed {
    const now = new Date(at(this.minute));
    const intervals = results.map(({ name }) => ({ checkName: name, intervalMs: minuteMs }));
    const input = { previous: this.state, results, now, runnerIntervalMs: null, intervals };
    const transitions = new CheckTransitionService();
    this.state = new OutageLogService().recordOutages(
      transitions.toNextState(this.state, results, now, intervals),
      input,
      transitions.computeTransitions(input),
    );
    const report: IRunReportInput = {
      label: 'nightly',
      startedAt: now,
      finishedAt: now,
      results,
      notifications: [],
      diagnostics: [],
    };
    this.feed = service.buildFeed(this.feed, {
      report: new RunReportService().buildReport(report),
      runId: `r${this.minute}`,
      location: 'default',
      nextState: this.state,
      isStateUnreadable: false,
      loadedCheckNames: results.map(({ name }) => name),
      schedulesByCheck: new Map(),
      minFailingLocations: 1,
      runnerIntervalMs: null,
      redactionSet: { secrets: [] },
      writtenAt: now,
      isRunFinished: true,
      ...changes,
    });
    this.minute += 1;
    return this.feed;
  }

  /** Makes one run of check `a` for each status and gives the last feed's entry of it. */
  runEach(statuses: ReadonlyArray<MonitorCheckStatus | 'slow'>): IStatusFeed['checks'][string] {
    const feeds = statuses.map((status) => this.run([result(status)]));
    const check = feeds.at(-1)?.checks.a;
    if (check === undefined) {
      throw new Error('the feed has no check a');
    }
    return check;
  }
}

describe('StatusFeedService (F50 task 1706)', () => {
  it('writes since and the last ten runs of each check', () => {
    const monitor = new SpecMonitor();
    monitor.runEach([...Array.from({ length: 9 }, () => passed), failed, failed]);
    expect(monitor.feed?.checks.a).toEqual({
      state: StatusFeedState.failing,
      since: at(9),
      runsInState: 2,
      lastRunAt: at(10),
      intervalMs: minuteMs,
      recent: 'ppppppppff',
    });
    expect(monitor.feed?.outages).toEqual([
      { check: 'a', startedAt: at(9), endedAt: null, failedRuns: 2, isSlowOnly: false },
    ]);

    expect(monitor.runEach([passed])).toMatchObject({
      state: StatusFeedState.passing,
      since: at(11),
      runsInState: 1,
    });
    expect(monitor.feed?.outages[0]).toMatchObject({ startedAt: at(9), endedAt: at(11) });
  });

  it('writes the letters for slow, skipped and not run', () => {
    const monitor = new SpecMonitor();
    const states = (['slow', skipped, notRun, failed, passed] as const).map(
      (status) => monitor.runEach([status]).state,
    );
    expect(states).toEqual(['slow', 'skipped', 'notRun', 'failing', 'passing']);
    expect(monitor.feed?.checks.a?.recent).toBe('sknfp');
  });

  it('starts anew between slow and failing, and keeps the start of an outage over a skipped run', () => {
    expect(new SpecMonitor().runEach(['slow', 'slow', failed])).toMatchObject({
      state: StatusFeedState.failing,
      since: at(2),
      runsInState: 1,
    });
    expect(new SpecMonitor().runEach([failed, failed, skipped, notRun, failed])).toMatchObject({
      since: at(0),
      runsInState: 3,
    });
  });

  it('takes the start of an outage from the state when there is no feed yet', () => {
    const monitor = new SpecMonitor();
    monitor.runEach([failed, failed]);
    monitor.feed = null;
    expect(monitor.runEach([failed])).toMatchObject({
      since: at(0),
      runsInState: 3,
      recent: 'f',
    });
  });

  it('gives a check that was never reached no last run', () => {
    expect(new SpecMonitor().runEach([notRun])).toMatchObject({
      state: StatusFeedState.notRun,
      since: at(0),
      lastRunAt: null,
      intervalMs: null,
    });
  });

  it('says by when the next run is due, for each check and for the soonest of them', () => {
    const monitor = new SpecMonitor();
    const schedulesByCheck = new Map([
      ['a', { everyMs: minuteMs, cron: null }],
      ['weekly', { everyMs: null, cron: '0 6 * * 1' }],
    ]);
    const loadedCheckNames = ['a', 'by-hand', 'never', 'weekly'];
    const feed = monitor.run(
      [
        result(passed),
        result(passed, 'weekly'),
        result(passed, 'by-hand'),
        result(notRun, 'never'),
      ],
      { schedulesByCheck, loadedCheckNames },
    );
    expect(feed.nextRunBy).toBe(at(5));
    expect(feed.checks.a?.nextRunBy).toBe(at(5));
    // Tuesday's run, so next Monday at six, and two hours.
    expect(feed.checks.weekly?.nextRunBy).toBe('2027-01-04T08:00:00.000Z');
    expect(feed.checks['by-hand']).not.toHaveProperty('nextRunBy');
    expect(feed.checks.never).not.toHaveProperty('nextRunBy');
    expect(parseStatusFeedText(toStatusFeedText(feed), 'default').feed).toEqual(feed);

    // A check that was not due goes by its own last run, and by its schedule of now.
    const later = monitor.run([result(passed)], {
      loadedCheckNames,
      schedulesByCheck: new Map([['weekly', { everyMs: 60 * minuteMs, cron: null }]]),
    });
    expect(later.checks.weekly?.nextRunBy).toBe(at(180));
    expect(later.checks.a).not.toHaveProperty('nextRunBy');
  });

  it('says the run is not finished in a partial feed', () => {
    const monitor = new SpecMonitor();
    const loadedCheckNames = ['a', 'b'];
    const before = monitor.run([result(passed), result(passed, 'b')], { loadedCheckNames });
    const partial = monitor.run([result(failed)], { loadedCheckNames, isRunFinished: false });

    expect(before.isRunFinished).toBe(true);
    expect(partial.isRunFinished).toBe(false);
    expect(partial.checks.a?.state).toBe(StatusFeedState.failing);
    expect(partial.checks.b).toEqual(before.checks.b);
  });

  it('stays under 25 KB for 100 checks', () => {
    const monitor = new SpecMonitor();
    const names = Array.from({ length: 100 }, (_unused, index) => `payments-api-${100 + index}`);
    for (let run = 0; run < 11; run += 1) {
      monitor.run(names.map((name) => result(passed, name)));
    }
    const schedulesByCheck = new Map(
      names.map((name) => [name, { everyMs: minuteMs, cron: null }]),
    );
    const feed = monitor.run(
      names.map((name) => result(skipped, name)),
      { schedulesByCheck },
    );
    const text = toStatusFeedText(feed);
    expect(Buffer.byteLength(text)).toBeLessThan(25_000);
    expect(parseStatusFeedText(text, 'default').feed).toEqual(feed);
  });

  it('holds host names and never a path, a query or a port', () => {
    const { hosts } = new SpecMonitor().run([
      result(passed, 'a', 'https://API.example.com:8443/v1/cards?key=abc#top'),
      result(passed, 'b', 'https://user:pass@pay.example.com/charge'),
      result(passed, 'c', 'http://api.example.com/health'),
      result(passed, 'd', 'http://[::1]:8080/'),
      result(passed, 'e', 'not a url'),
    ]);
    expect(hosts).toEqual(['api.example.com', 'pay.example.com']);
  });

  it('holds no secret and no host name that came from one', () => {
    const scanner = new SecretSentinelScanner(2);
    const [tenant = '', key = ''] = scanner.values;
    const baseUrl = 'https://Internal.Example.com/v2';
    const secrets = [
      { name: 'BASE_URL', value: baseUrl },
      { name: 'HOST', value: 'Hidden.Example.com' },
      { name: 'TENANT', value: tenant },
      { name: 'KEY', value: key },
    ];
    const urls = [
      `https://${tenant}.example.com/`,
      `https://api.example.com/v1?key=${key}`,
      `${baseUrl}/cards`,
      'https://internal.example.com/cards',
      'https://hidden.example.com:8443/',
    ];
    const redacted = new RunReportService().redact(
      {
        label: 'nightly',
        startedAt: new Date(origin),
        finishedAt: new Date(origin),
        results: urls.map((url, index) => result(passed, `c${index}`, url)),
        notifications: [],
        diagnostics: [],
      },
      { secrets },
    );
    for (const results of [redacted.results, urls.map((url, i) => result(passed, `c${i}`, url))]) {
      const feed = new SpecMonitor().run([...results], { redactionSet: { secrets } });
      expect(feed.hosts).toEqual(['api.example.com']);
      expect(scanner.scanTexts([toStatusFeedText(feed)])).toEqual([]);
      expect(toStatusFeedText(feed).toLowerCase()).not.toMatch(/sentinel|internal|hidden/u);
    }
  });

  it('keeps a host until every check has passed without calling it, and at most fifty', () => {
    const monitor = new SpecMonitor();
    monitor.run([result(passed, 'a', 'https://old.example.com/')]);
    expect(monitor.run([result(failed, 'a', 'https://new.example.com/')]).hosts).toEqual([
      'new.example.com',
      'old.example.com',
    ]);
    expect(monitor.run([result(passed, 'a', 'https://new.example.com/')]).hosts).toEqual([
      'new.example.com',
    ]);

    const many = Array.from({ length: 60 }, (_unused, index) =>
      result(passed, `c${index}`, `https://h${index}.example.com/`),
    );
    expect(monitor.run(many).hosts).toHaveLength(statusFeedHostsKept);
  });

  it('leaves out a check the directory no longer holds, with its outages', () => {
    const monitor = new SpecMonitor();
    monitor.run([result(failed), result(failed, 'gone')]);
    const feed = monitor.run([result(failed)]);
    expect(Object.keys(feed.checks)).toEqual(['a']);
    expect(feed.outages.map(({ check }) => check)).toEqual(['a']);
  });

  it('lists the newest 500 outages of all checks, oldest first', () => {
    const monitor = new SpecMonitor();
    for (let run = 0; run < outagesKept + 2; run += 1) {
      monitor.run([result(failed), result(failed, 'b')]);
      monitor.run([result(passed), result(passed, 'b')]);
    }
    const outages = monitor.feed?.outages ?? [];
    expect(outages).toHaveLength(outagesKept);
    const starts = outages.map(({ startedAt }) => startedAt);
    expect(starts).toEqual(starts.toSorted());
    expect(starts.at(-1)).toBe(at(2 * (outagesKept + 1)));
  });

  it('keeps the outages and the quorum it held when the state or config.yml cannot be read', () => {
    const monitor = new SpecMonitor();
    monitor.run([result(failed)], { minFailingLocations: 2 });
    monitor.state = emptyMonitorState();
    const feed = monitor.run([result(failed)], {
      isStateUnreadable: true,
      minFailingLocations: null,
    });
    expect(feed.outages).toMatchObject([{ check: 'a', startedAt: at(0) }]);
    expect(feed.minFailingLocations).toBe(2);
  });
});

describe('parseStatusFeedText (F50 task 1706)', () => {
  const feed = new SpecMonitor().run([result(failed)]);

  it('refuses a newer schema version by name', () => {
    const newer = toStatusFeedText(feed).replace('"schemaVersion":1', '"schemaVersion":2');
    expect(parseStatusFeedText(newer, 'default')).toEqual({
      feed: null,
      problem: 'it has schema version 2, and this stainlex reads version 1: update stainlex here',
      isAccessFailure: false,
    });
  });

  it.each([
    ['text that is not JSON', 'secret-body', 'it is not valid JSON'],
    ['null', 'null', 'it does not match the status feed format'],
    ['another document', '{"schemaVersion":1}', 'it does not match the status feed format'],
    [
      'an unknown letter',
      toStatusFeedText(feed).replace('"recent":"f"', '"recent":"x"'),
      'it does not match the status feed format',
    ],
    [
      'the feed of another location',
      toStatusFeedText({ ...feed, location: 'eu-west' }),
      'it is the status feed of another location, eu-west',
    ],
  ])('refuses %s without quoting it', (_name, text, problem) => {
    expect(parseStatusFeedText(text, 'default')).toEqual({
      feed: null,
      problem,
      isAccessFailure: false,
    });
  });
});
