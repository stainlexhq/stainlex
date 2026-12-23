import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStainlexCore, type IStainlexCore } from '@stainlex/core';
import type { IMonitorRunReport } from '@stainlex/monitor';
import { FakeClock, FakeTimer } from '@stainlex/monitor/test-support';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const directories: string[] = [];

/** The real core on a fake clock; no check runs here, so nothing reaches the network. */
function buildCore(): IStainlexCore {
  const clock = new FakeClock();
  return createStainlexCore({
    clock,
    random: { nextFloat: () => 0.5 },
    monitorPartOverrides: { clock, monotonicClock: new FakeClock(), timer: new FakeTimer(clock) },
  });
}

/** `stainlex monitor run` over an empty check directory with extra flags; what it printed and its exit code. */
async function runMonitor(
  flags: readonly string[],
): Promise<{ exitCode: ExitCode; report: IMonitorRunReport | null; stderr: string }> {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-monitor-location-'));
  directories.push(root);
  mkdirSync(join(root, 'monitors'));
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
      'run',
      '--dir',
      join(root, 'monitors'),
      '--state',
      join(root, 'state.json'),
      '--no-report-file',
      '--no-notify',
      ...flags,
    ],
    process.cwd(),
  );
  const report = reporter.stdout === '' ? null : (JSON.parse(reporter.stdout) as IMonitorRunReport);
  return { exitCode, report, stderr: reporter.stderr };
}

afterEach(() => {
  vi.unstubAllEnvs();
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('stainlex monitor run --location (F48 M17, task 1203)', () => {
  it('reports the location given, else STAINLEX_MONITOR_LOCATION, else default', async () => {
    expect((await runMonitor([])).report?.location).toBe('default');
    expect((await runMonitor(['--location', 'eu-west'])).report?.location).toBe('eu-west');
    vi.stubEnv('STAINLEX_MONITOR_LOCATION', 'us-east');
    expect((await runMonitor([])).report?.location).toBe('us-east');
    expect((await runMonitor(['--location', 'eu-west'])).report?.location).toBe('eu-west');
  });

  it('exits 2, running nothing, for a location outside the pattern', async () => {
    const refused = await runMonitor(['--location', 'EU West']);
    expect(refused.exitCode).toBe(ExitCode.usage);
    expect(refused.report).toBeNull();
    expect(refused.stderr).toContain('"EU West" is not a valid location');
  });
});
