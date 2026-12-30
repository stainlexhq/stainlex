import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { createStainlexCore, stainlexVersion } from '@stainlex/core';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import {
  type IMonitorDaemonRequest,
  type IMonitorRunReport,
  type IMonitorRunRequest,
  type IMonitorState,
  type ISlackWebhookBody,
  MonitorCheckStatus,
  NodeHttpRequester,
  parseStatusFeedText,
  StatusFeedState,
} from '../../packages/monitor/src/index.js';
import {
  createScriptedServer,
  FakeClock,
  FakeTimer,
  type IScriptedServerHandle,
  LoopbackOnlyHttpRequester,
  ScriptedAction,
} from '../../packages/monitor/src/test-support/monitor.spec-support.js';
import { GlobalClock } from '../../packages/monitor/src/services/global.clock.js';
import { GlobalMonotonicClock } from '../../packages/monitor/src/services/global.monotonic-clock.js';
import { repositoryRoot, runCli, testTimeoutMs } from './e2e-support.js';

/**
 * F48 acceptance 3 (M13 task 982): the daemon holds a 1-minute schedule for 24 hours with no missed run, and a gap in
 * the 5-minute GitHub workflow is reported as missed runs. Offline: scripted loopback servers, and a fake clock for
 * the daemon's day (the CI gap runs the built CLI on the real clock, with a state written relative to it).
 */

/** One daemon run's check, as the spec reads it. */
interface IDaemonDayTally {
  runs: number;
  startedAtOffsetsMs: number[];
  missedRunsTotal: number;
  overlapSkippedTotal: number;
}

/** The part of the CLI's JSON outcome this spec reads. */
interface IRunOutcome {
  checks: Array<Pick<IMonitorRunReport['checks'][number], 'name' | 'missedRuns'>>;
}

const minuteMs = 60_000;
const dayMs = 24 * 60 * minuteMs;
const runsPerDay = 1440;
const dayStart = new Date('2026-12-11T00:00:00.000Z');
const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-f48-acceptance-3-'));
const stops: Array<() => Promise<void>> = [];
const feedWaitLimitMs = 40_000;

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
  rmSync(scratchDirectory, { recursive: true, force: true });
});

/** @returns the text of a check that GETs `/ok` of a server and asserts a 200, on a schedule. */
function buildCheckText(name: string, origin: string, every: string, extra: string[]): string {
  return [
    `name: ${name}`,
    `schedule: { every: ${every} }`,
    ...extra,
    'steps:',
    `  - request: { method: GET, url: "${origin}/ok" }`,
    '    assert:',
    '      - { source: status, is: equals, value: 200 }',
    '',
  ].join('\n');
}

/** Starts a scripted server whose `/ok` answers 200 `count` times. */
async function startTarget(count: number): Promise<IScriptedServerHandle> {
  const handle = await createScriptedServer().start([
    {
      method: 'GET',
      path: '/ok',
      responses: Array.from({ length: count }, () => ({
        action: ScriptedAction.respond,
        status: 200,
        body: {},
      })),
    },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** Makes a workspace with one check file; @returns its check directory and state path. */
function writeWorkspace(name: string, checkText: string): { directory: string; statePath: string } {
  const root = join(scratchDirectory, name);
  const directory = join(root, 'monitors');
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'heartbeat.monitor.yml'), checkText);
  return { directory, statePath: join(root, 'state.json') };
}

describe('f48-acceptance-3', () => {
  it(
    'the daemon runs a 1-minute check 1 440 times in a fake day with no missed run',
    async () => {
      const target = await startTarget(runsPerDay);
      const { directory, statePath } = writeWorkspace(
        'daemon-day',
        buildCheckText('heartbeat', target.origin, '1m', []),
      );
      const clock = new FakeClock(dayStart);
      const baseTimer = new FakeTimer(clock);
      const controller = new AbortController();
      const core = createStainlexCore({
        clock,
        random: { nextFloat: () => 0.5 },
        monitorPartOverrides: {
          clock,
          monotonicClock: new FakeClock(),
          timer: {
            wait: async (durationMs, signal): Promise<void> => {
              await baseTimer.wait(durationMs, signal);
              if (clock.nowMs() >= dayMs) {
                controller.abort();
              }
            },
          },
          httpRequester: new LoopbackOnlyHttpRequester(new NodeHttpRequester(new FakeClock())),
          generatorVersion: stainlexVersion,
        },
      });
      const request: IMonitorDaemonRequest = {
        checkDirectory: directory,
        statePath,
        location: 'default',
        history: null,
        dashboard: null,
        includesDashboardExcerpts: true,
        environmentName: null,
        label: null,
        concurrency: 4,
        runnerIntervalMs: null,
        runnerLabel: null,
        isNotifying: false,
        repositoryRoot: directory,
        environment: {},
        buildSource: {
          startDirectory: directory,
          configOverride: null,
          specOverrides: [],
          isVerbose: false,
          allowRemoteRefs: false,
        },
      };
      const tally: IDaemonDayTally = {
        runs: 0,
        startedAtOffsetsMs: [],
        missedRunsTotal: 0,
        overlapSkippedTotal: 0,
      };
      const passFailures: string[] = [];

      await core.monitor.daemon(
        request,
        {
          onRun: (report): void => {
            tally.runs += 1;
            tally.startedAtOffsetsMs.push(Date.parse(report.startedAt) - dayStart.getTime());
            for (const check of report.checks) {
              tally.missedRunsTotal += check.missedRuns;
              tally.overlapSkippedTotal += check.overlapSkipped;
              expect(check.status).toBe(MonitorCheckStatus.passed);
            }
          },
          onPassFailed: (message): void => {
            passFailures.push(message);
          },
          onHeartbeatFailed: (heartbeat): void => {
            passFailures.push(`heartbeat failed: ${heartbeat.reason ?? 'not pinged'}`);
          },
        },
        controller.signal,
      );

      expect(passFailures).toStrictEqual([]);
      expect(tally.runs).toBe(runsPerDay);
      expect(tally.startedAtOffsetsMs).toStrictEqual(
        Array.from({ length: runsPerDay }, (_, index) => index * minuteMs),
      );
      expect(tally.missedRunsTotal).toBe(0);
      expect(tally.overlapSkippedTotal).toBe(0);
      expect(target.listRecordedRequests()).toHaveLength(runsPerDay);
    },
    testTimeoutMs,
  );

  it(
    'a 17-minute gap in the 5-minute workflow is reported as 2 missed runs, and Slack gets the line',
    async () => {
      const target = await startTarget(1);
      const slack = await createScriptedServer().start([
        {
          method: 'POST',
          path: '/hook',
          responses: [{ action: ScriptedAction.respond, status: 200, rawBody: 'ok' }],
        },
      ]);
      stops.push(() => slack.stop());
      const { directory, statePath } = writeWorkspace(
        'ci-gap',
        buildCheckText('heartbeat', target.origin, '5m', [
          'slack: { webhook: "{{env.SLACK_HOOK}}" }',
        ]),
      );
      const gapMs = 17 * minuteMs;
      const previous: IMonitorState = {
        schemaVersion: 1,
        checks: [
          {
            name: 'heartbeat',
            lastRunAt: new Date(Date.now() - gapMs).toISOString(),
            lastStatus: MonitorCheckStatus.passed,
            consecutiveFailures: 0,
            failingSince: null,
            scheduleIntervalMs: 5 * minuteMs,
          },
        ],
      };
      writeFileSync(statePath, `${JSON.stringify(previous, null, 2)}\n`);

      vi.stubEnv('SLACK_HOOK', `${slack.origin}/hook`);
      const run = await runCli(repositoryRoot, [
        '--format',
        'json',
        'monitor',
        'run',
        '--due',
        '--dir',
        directory,
        '--state',
        statePath,
        '--runner-interval',
        '5m',
        '--no-report-file',
      ]);

      expect(run.exitCode).toBe(0);
      const outcome = JSON.parse(run.stdout) as IRunOutcome;
      expect(outcome.checks.map(({ name, missedRuns }) => ({ name, missedRuns }))).toStrictEqual([
        { name: 'heartbeat', missedRuns: 2 },
      ]);
      const posts = slack.listRecordedRequests();
      expect(posts).toHaveLength(1);
      expect((JSON.parse(posts[0]?.body ?? '') as ISlackWebhookBody).text).toMatch(
        /Missed runs: \*heartbeat\* last ran .*, 17 min ago; about 2 runs missed \(every 5m\)/u,
      );
    },
    testTimeoutMs,
  );

  it(
    'has the outage in the feed after a killed run',
    async () => {
      const failing = await createScriptedServer().start([
        {
          method: 'GET',
          path: '/ok',
          responses: [{ action: ScriptedAction.respond, status: 500, body: {} }],
        },
        { method: 'GET', path: '/stuck', responses: [{ action: ScriptedAction.hang }] },
      ]);
      stops.push(() => failing.stop());
      const { directory, statePath } = writeWorkspace(
        'killed-run',
        buildCheckText('broken', failing.origin, '1m', []),
      );
      writeFileSync(
        join(directory, 'stuck.monitor.yml'),
        buildCheckText('stuck', failing.origin, '1m', []).replace('/ok', '/stuck'),
      );
      const historyRoot = join(scratchDirectory, 'killed-run', 'history');
      const feedPath = join(historyRoot, 'history', 'feed', 'default.json');
      const core = createStainlexCore({
        clock: new GlobalClock(),
        random: { nextFloat: () => 0.5 },
        monitorPartOverrides: {
          httpRequester: new LoopbackOnlyHttpRequester(
            new NodeHttpRequester(new GlobalMonotonicClock()),
          ),
          generatorVersion: stainlexVersion,
        },
      });
      const request: IMonitorRunRequest = {
        checkDirectory: directory,
        statePath,
        names: [],
        isDueOnly: false,
        environmentName: null,
        label: null,
        concurrency: 16,
        runnerIntervalMs: null,
        runnerLabel: null,
        isNotifying: false,
        repositoryRoot: directory,
        reportPath: null,
        overlapSkippedByName: new Map(),
        hostTimeLimitMs: null,
        location: 'default',
        history: historyRoot,
        dashboard: null,
        includesDashboardExcerpts: true,
        environment: {},
        buildSource: {
          startDirectory: directory,
          configOverride: null,
          specOverrides: [],
          isVerbose: false,
          allowRemoteRefs: false,
        },
      };
      const stopHost = new AbortController();
      const run = core.monitor.run(request, stopHost.signal).catch(() => null);

      // The check that hangs keeps the run open past its first partial write; the host then stops it.
      for (let waitedMs = 0; !existsSync(feedPath) && waitedMs < feedWaitLimitMs; waitedMs += 500) {
        await delay(500);
      }
      const feedRead = parseStatusFeedText(readFileSync(feedPath, 'utf8'), 'default');
      stopHost.abort();
      await run;

      expect(feedRead.problem).toBeNull();
      expect(feedRead.feed?.isRunFinished).toBe(false);
      expect(feedRead.feed?.checks.broken?.state).toBe(StatusFeedState.failing);
      expect(feedRead.feed?.checks.broken?.recent).toBe('f');
      expect(feedRead.feed?.checks.stuck).toBeUndefined();
      expect(feedRead.feed?.outages).toMatchObject([
        { check: 'broken', endedAt: null, failedRuns: 1, isSlowOnly: false },
      ]);
    },
    testTimeoutMs,
  );
});
