import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStainlexCore, type IStainlexCore } from '@stainlex/core';
import {
  FileRunHistoryStore,
  type IMonitorRunReport,
  type IMonitorRunRequest,
} from '@stainlex/monitor';
import { FakeClock, FakeTimer } from '@stainlex/monitor/test-support';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const directories: string[] = [];

/** What one `monitor run` handed the monitor, and every history store the run built. */
interface IHistoryRun {
  exitCode: ExitCode;
  stderr: string;
  requests: IMonitorRunRequest[];
  historiesBuilt: string[];
  root: string;
}

/**
 * `stainlex monitor run` over an empty check directory with extra flags, on the real core and a fake clock. Whatever
 * the history value, the history is kept in `<root>/history-store`, so no spec writes outside its own directory.
 */
async function runMonitor(
  flags: readonly string[],
  command: 'run' | 'daemon' | 'serve' = 'run',
): Promise<IHistoryRun> {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-monitor-history-'));
  directories.push(root);
  mkdirSync(join(root, 'monitors'));
  const requests: IMonitorRunRequest[] = [];
  const historiesBuilt: string[] = [];
  const buildCore = (): IStainlexCore => {
    const clock = new FakeClock();
    const core = createStainlexCore({
      clock,
      random: { nextFloat: () => 0.5 },
      monitorPartOverrides: {
        clock,
        monotonicClock: new FakeClock(),
        timer: new FakeTimer(clock),
        createRunHistoryStore: (history) => {
          historiesBuilt.push(history);
          return new FileRunHistoryStore(join(root, 'history-store'));
        },
      },
    });
    return {
      ...core,
      monitor: {
        ...core.monitor,
        run: (request, signal): Promise<IMonitorRunReport> => {
          requests.push(request);
          return core.monitor.run(request, signal);
        },
      },
    };
  };
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    buildCore,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(
    [
      'node',
      'stainlex',
      '--format',
      'json',
      'monitor',
      command,
      '--dir',
      join(root, 'monitors'),
      ...(command === 'run'
        ? ['--state', join(root, 'state.json'), '--no-report-file', '--no-notify']
        : []),
      ...flags,
    ],
    process.cwd(),
  );
  return { exitCode, stderr: reporter.stderr, requests, historiesBuilt, root };
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('stainlex monitor run --history (F48 M17, task 1213)', () => {
  it('writes no history when --history is not given', async () => {
    const run = await runMonitor([]);
    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.requests.map(({ history }) => history)).toEqual([null]);
    expect(run.historiesBuilt).toEqual([]);
    expect(readdirSync(run.root).sort()).toEqual(['monitors', 'state.json']);
  });

  it('m17-history-acceptance-1 end to end: a run with --history writes its record and summary', async () => {
    const run = await runMonitor(['--history', 'team-history']);
    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.historiesBuilt).toEqual(['team-history']);
    const historyRoot = join(run.root, 'history-store', 'history');
    expect(readdirSync(join(historyRoot, 'runs', 'default'))).toHaveLength(1);
    expect(existsSync(join(historyRoot, 'summary', 'default.json'))).toBe(true);
  });

  it('runs with the --history given, else STAINLEX_MONITOR_HISTORY', async () => {
    const given = await runMonitor(['--history', 's3://hist/team']);
    expect(given.requests.map(({ history }) => history)).toEqual(['s3://hist/team']);
    vi.stubEnv('STAINLEX_MONITOR_HISTORY', '.stainlex/history');
    expect((await runMonitor([])).requests.map(({ history }) => history)).toEqual([
      '.stainlex/history',
    ]);
    expect((await runMonitor(['--history', 'h'])).requests.map(({ history }) => history)).toEqual([
      'h',
    ]);
  });

  it('exits 2, running nothing, for a history of no form --history takes', async () => {
    for (const command of ['run', 'daemon', 'serve'] as const) {
      const refused = await runMonitor(['--history', 'r2://hist'], command);
      expect(refused.exitCode).toBe(ExitCode.usage);
      expect(refused.requests).toEqual([]);
      expect(refused.stderr).toContain('The history location is not usable');
      expect(existsSync(join(refused.root, 'state.json'))).toBe(false);
    }
  });

  it('takes an s3 bucket with no prefix, as it takes a gs bucket', async () => {
    const run = await runMonitor(['--history', 's3://hist']);
    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.requests.map(({ history }) => history)).toEqual(['s3://hist']);
  });
});

describe('stainlex monitor run --dashboard (F48 M17, task 1216)', () => {
  it('runs with no dashboard when --dashboard and STAINLEX_MONITOR_DASHBOARD are not given', async () => {
    const run = await runMonitor(['--history', 'team-history']);
    expect(run.requests.map(({ dashboard }) => dashboard)).toEqual([null]);
    expect(existsSync(join(run.root, 'site'))).toBe(false);
  });

  it('runs with the --dashboard given, else STAINLEX_MONITOR_DASHBOARD, and rebuilds the site after the history', async () => {
    const root = mkdtempSync(join(tmpdir(), 'stainlex-monitor-dashboard-'));
    directories.push(root);
    const site = join(root, 'site');
    const given = await runMonitor(['--history', 'team-history', '--dashboard', site]);
    expect(given.exitCode).toBe(ExitCode.success);
    expect(given.requests.map(({ dashboard }) => dashboard)).toEqual([site]);
    expect(existsSync(join(site, 'index.html'))).toBe(true);
    vi.stubEnv('STAINLEX_MONITOR_DASHBOARD', join(root, 'from-environment'));
    const fromEnvironment = await runMonitor(['--history', 'h']);
    expect(fromEnvironment.requests.map(({ dashboard }) => dashboard)).toEqual([
      join(root, 'from-environment'),
    ]);
    const flagWins = await runMonitor(['--history', 'h', '--dashboard', join(root, 'flag-wins')]);
    expect(flagWins.requests.map(({ dashboard }) => dashboard)).toEqual([join(root, 'flag-wins')]);
  });

  it('carries --no-excerpts on the request, on by default, and leaves excerpts out of the rebuilt site', async () => {
    const run = await runMonitor(['--history', 'h']);
    expect(run.requests.map(({ includesDashboardExcerpts }) => includesDashboardExcerpts)).toEqual([
      true,
    ]);
    const root = mkdtempSync(join(tmpdir(), 'stainlex-monitor-excerpts-'));
    directories.push(root);
    const refused = await runMonitor([
      '--history',
      'h',
      '--dashboard',
      join(root, 'site'),
      '--no-excerpts',
    ]);
    expect(refused.exitCode).toBe(ExitCode.success);
    expect(
      refused.requests.map(({ includesDashboardExcerpts }) => includesDashboardExcerpts),
    ).toEqual([false]);
  });

  it('exits 2, running nothing, for a dashboard with no history, from the flag or the variable', async () => {
    for (const command of ['run', 'daemon', 'serve'] as const) {
      const refused = await runMonitor(['--dashboard', 'site'], command);
      expect(refused.exitCode).toBe(ExitCode.usage);
      expect(refused.requests).toEqual([]);
      expect(refused.stderr).toContain('A dashboard is built from the run history');
    }
    vi.stubEnv('STAINLEX_MONITOR_DASHBOARD', 'site');
    expect((await runMonitor([])).exitCode).toBe(ExitCode.usage);
  });
});
