import type { IStainlexCore } from '@stainlex/core';
import {
  AlertChannelKind,
  AlertEventKind,
  DeliveryStatus,
  HeartbeatStatus,
  ImportFileInvalidException,
  type IMonitorBundleOutcome,
  type IMonitorBundleRequest,
  type IMonitorCore,
  type IMonitorDaemonRequest,
  type IMonitorDashboardRequest,
  type IMonitorInitRequest,
  type IMonitorRunReport,
  type IMonitorWriteOutcome,
  MonitorBundleTarget,
  MonitorCheckUnknownException,
  monitorCheckFileSchema,
  monitorRunReportSchema,
  monitorSettingsFileSchema,
  RunscopeRequestFailedException,
  RunscopeTokenMissingException,
} from '@stainlex/monitor';
import { describe, expect, it } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** One `stainlex monitor` command line: its exit code, what it printed and what the monitor was asked. */
interface IMonitorCliRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
  daemonRequests: IMonitorDaemonRequest[];
}

/** A report of a run that passed. */
const passingReport: IMonitorRunReport = {
  schemaVersion: 1,
  label: 'ci',
  startedAt: '2026-12-11T00:00:00.000Z',
  finishedAt: '2026-12-11T00:00:01.000Z',
  isFailing: false,
  checks: [],
  notifications: [],
  diagnostics: [],
};

/** A write that planned and wrote one file. */
const writtenOutcome: IMonitorWriteOutcome = {
  plannedPaths: ['monitors/a.yml'],
  writtenPaths: ['monitors/a.yml'],
  diagnostics: [],
  isFailing: false,
};

/** A Lambda bundle that was written. */
const bundledOutcome: IMonitorBundleOutcome = {
  plannedPaths: ['out/bundle-summary.json'],
  writtenPaths: ['out/bundle-summary.json'],
  diagnostics: [],
  isFailing: false,
  summary: {
    checks: 2,
    files: 3,
    scripts: 1,
    steps: 5,
    target: MonitorBundleTarget.awsLambda,
    unzippedBytes: 3 * 1024 * 1024,
    validators: 4,
    worstCaseRequests: 12,
  },
};

/**
 * Runs one command line against a fake pipeline whose monitor answers like a built one, except for what `overrides`
 * replaces.
 *
 * @param args - the arguments after `stainlex`.
 * @param overrides - the monitor methods the spec replaces.
 */
async function runCli(
  args: readonly string[],
  overrides: Partial<IMonitorCore> = {},
): Promise<IMonitorCliRun> {
  const daemonRequests: IMonitorDaemonRequest[] = [];
  const monitor: IMonitorCore = {
    checkFileSchema: monitorCheckFileSchema,
    runReportSchema: monitorRunReportSchema,
    settingsFileSchema: monitorSettingsFileSchema,
    run: () => Promise.resolve(passingReport),
    runOnce: () => Promise.resolve(passingReport),
    daemon: (request) => {
      daemonRequests.push(request);
      return Promise.resolve();
    },
    init: () => writtenOutcome,
    importRunscope: () => Promise.resolve({ ...writtenOutcome, reportText: '', fidelity: [] }),
    generate: () => Promise.resolve(writtenOutcome),
    bundle: () => Promise.resolve({ ...writtenOutcome, summary: null }),
    setUpDeno: () => Promise.reject(new Error('unexpected')),
    explain: () => ({ checks: [], failedDeliveries: [] }),
    dashboard: () => Promise.resolve(writtenOutcome),
    ...overrides,
  };
  const stainlexCore: IStainlexCore = {
    ...uncalledWorkspaceWatchAndConformanceMethods,
    version: '9.9.9',
    build: () => Promise.reject(new Error('unexpected')),
    lint: () => Promise.reject(new Error('unexpected')),
    transformSpec: () => Promise.reject(new Error('unexpected')),
    configSchema: {},
    stop: () => Promise.resolve(),
    kill: () => undefined,
    monitor,
  };
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    () => stainlexCore,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', 'stainlex', ...args], '/work');
  return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr, daemonRequests };
}

describe('stainlex monitor', () => {
  it('lists monitor in help', async () => {
    const { exitCode, stdout } = await runCli(['--help']);

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toContain('monitor');
  });

  it('refuses --format junit on lint', async () => {
    const { exitCode, stderr } = await runCli(['--format', 'junit', 'lint']);

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('--format junit is for monitor run only');
  });

  it('accepts jsonl on monitor daemon', async () => {
    const { exitCode, daemonRequests } = await runCli(['--format', 'jsonl', 'monitor', 'daemon']);

    expect(exitCode).toBe(ExitCode.success);
    expect(daemonRequests).toHaveLength(1);
    expect(daemonRequests[0]?.buildSource.startDirectory).toBe('/work');
    expect(daemonRequests[0]?.checkDirectory).toBe('monitors');
  });

  it('passes --location to the daemon, else default, and refuses one outside the pattern', async () => {
    const located = await runCli(['monitor', 'daemon', '--location', 'eu-west']);
    expect(located.daemonRequests[0]?.location).toBe('eu-west');
    expect((await runCli(['monitor', 'daemon'])).daemonRequests[0]?.location).toBe('default');
    const refused = await runCli(['monitor', 'daemon', '--location', 'EU West']);
    expect(refused.exitCode).toBe(ExitCode.usage);
    expect(refused.daemonRequests).toHaveLength(0);
  });

  it('prints one jsonl line per daemon run', async () => {
    const { exitCode, stdout } = await runCli(['--format', 'jsonl', 'monitor', 'daemon'], {
      daemon: (_request, onRun) => {
        onRun.onRun(passingReport);
        onRun.onRun(passingReport);
        return Promise.resolve();
      },
    });

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout.split('\n')).toEqual([
      JSON.stringify(passingReport),
      JSON.stringify(passingReport),
      '',
    ]);
  });

  it("prints a quiet pass's failed heartbeat to stderr", async () => {
    const { exitCode, stdout, stderr } = await runCli(['--format', 'jsonl', 'monitor', 'daemon'], {
      daemon: (_request, onRun) => {
        onRun.onHeartbeatFailed({
          status: HeartbeatStatus.failed,
          url: '{{env.HB_URL}}',
          reason: 'the heartbeat URL answered HTTP 404',
        });
        return Promise.resolve();
      },
    });

    expect(exitCode).toBe(ExitCode.success);
    expect(stderr).toBe(
      'warning: heartbeat failed: url {{env.HB_URL}}, reason: the heartbeat URL answered HTTP 404\n',
    );
    expect(stdout).toBe('');
  });

  it('prints one stderr line per failed delivery of a daemon run (M17 task 1223)', async () => {
    const undelivered: IMonitorRunReport = {
      ...passingReport,
      isFailing: true,
      deliveries: [
        {
          channel: 'oncall',
          kind: AlertChannelKind.email,
          event: AlertEventKind.run,
          checks: [],
          status: DeliveryStatus.failed,
          attempts: 1,
          httpStatus: null,
          reason: 'connect ECONNREFUSED 127.0.0.1:1',
          claimedBy: null,
        },
      ],
    };
    const { exitCode, stdout, stderr } = await runCli(['--format', 'jsonl', 'monitor', 'daemon'], {
      daemon: (_request, onRun) => {
        onRun.onRun(undelivered);
        return Promise.resolve();
      },
    });

    expect(exitCode).toBe(ExitCode.success);
    expect(stderr).toBe(
      'error: delivery failed: channel oncall, kind email, status failed, reason: connect ECONNREFUSED 127.0.0.1:1\n',
    );
    expect(stdout).toBe(`${JSON.stringify(undelivered)}\n`);
  });

  it('prints a failed daemon pass to stderr and keeps stdout for runs', async () => {
    const { exitCode, stdout, stderr } = await runCli(['--format', 'jsonl', 'monitor', 'daemon'], {
      daemon: (_request, onRun) => {
        onRun.onPassFailed('2026-12-11T00:00:00.000Z the state file cannot be written');
        onRun.onRun(passingReport);
        return Promise.resolve();
      },
    });

    expect(exitCode).toBe(ExitCode.success);
    expect(stderr).toBe('error: 2026-12-11T00:00:00.000Z the state file cannot be written\n');
    expect(stdout).toBe(`${JSON.stringify(passingReport)}\n`);
  });

  it('refuses jsonl on monitor run', async () => {
    const { exitCode } = await runCli(['--format', 'jsonl', 'monitor', 'run']);

    expect(exitCode).toBe(ExitCode.usage);
  });

  it('prints the check-file schema for monitor schema', async () => {
    const { exitCode, stdout } = await runCli(['monitor', 'schema']);

    expect(exitCode).toBe(ExitCode.success);
    expect(JSON.parse(stdout)).toEqual(monitorCheckFileSchema);
  });

  it('prints the run report schema for monitor schema --report', async () => {
    const { stdout } = await runCli(['monitor', 'schema', '--report']);

    expect(JSON.parse(stdout)).toEqual(monitorRunReportSchema);
  });

  it('prints the settings schema', async () => {
    const { exitCode, stdout } = await runCli(['monitor', 'schema', '--settings']);

    expect(exitCode).toBe(ExitCode.success);
    expect(JSON.parse(stdout)).toEqual(monitorSettingsFileSchema);
  });

  it('exits 2 for monitor schema with both --report and --settings', async () => {
    const { exitCode } = await runCli(['monitor', 'schema', '--report', '--settings']);

    expect(exitCode).toBe(ExitCode.usage);
  });

  it('exits 2 for a domain exception with exit code 2', async () => {
    const { exitCode, stderr } = await runCli(['monitor', 'run', 'nope'], {
      run: () => Promise.reject(new MonitorCheckUnknownException(['nope'], ['health'])),
    });

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toContain('No check named nope (known: health).');
  });

  it('exits 1 when the run report is failing', async () => {
    const { exitCode } = await runCli(['monitor', 'run'], {
      run: () => Promise.resolve({ ...passingReport, isFailing: true }),
    });

    expect(exitCode).toBe(ExitCode.failed);
  });

  it('refuses a --runner-interval that is not a duration', async () => {
    const { exitCode } = await runCli(['monitor', 'run', '--runner-interval', 'soon']);

    expect(exitCode).toBe(ExitCode.usage);
  });

  it('prints what monitor generate wrote, as JSON under --format json', async () => {
    const { exitCode, stdout } = await runCli(['--format', 'json', 'monitor', 'generate']);

    expect(exitCode).toBe(ExitCode.success);
    expect(JSON.parse(stdout)).toEqual(writtenOutcome);
  });

  it.each([
    [new RunscopeTokenMissingException('RUNSCOPE_ACCESS_TOKEN'), ExitCode.usage],
    [new RunscopeRequestFailedException('/buckets/b1/tests', 'status 500'), ExitCode.failed],
    [new ImportFileInvalidException('a.json', '', 'expected a test'), ExitCode.failed],
  ])('prints %s with its code, as one document under json', async (refusal, expectedExitCode) => {
    const importRunscope: IMonitorCore['importRunscope'] = () => Promise.reject(refusal);
    const command = ['monitor', 'import', 'runscope', '--bucket', 'b1'];

    const pretty = await runCli(command, { importRunscope });
    const json = await runCli(['--format', 'json', ...command], { importRunscope });

    expect(pretty.exitCode).toBe(expectedExitCode);
    expect(pretty.stdout).toContain(`error ${refusal.code}`);
    expect(pretty.stdout).toContain(refusal.message);
    expect(json.exitCode).toBe(expectedExitCode);
    expect(json.stderr).toBe('');
    expect(JSON.parse(json.stdout)).toMatchObject({
      writtenPaths: [],
      isFailing: true,
      diagnostics: [{ code: refusal.code, severity: 'error', message: refusal.message }],
    });
  });

  it('exits 1 when monitor generate raised an Error', async () => {
    const { exitCode } = await runCli(['monitor', 'generate'], {
      generate: () => Promise.resolve({ ...writtenOutcome, isFailing: true }),
    });

    expect(exitCode).toBe(ExitCode.failed);
  });

  it('accepts --ci github as --target github', async () => {
    const requests: IMonitorInitRequest[] = [];
    const init: IMonitorCore['init'] = (request) => {
      requests.push(request);
      return writtenOutcome;
    };

    const viaCi = await runCli(['monitor', 'init', '--ci', 'github'], { init });
    const viaTarget = await runCli(['monitor', 'init', '--target', 'github'], { init });

    expect(viaCi.exitCode).toBe(ExitCode.success);
    expect(viaTarget.exitCode).toBe(ExitCode.success);
    expect(requests).toHaveLength(2);
    expect(requests[0]).toEqual(requests[1]);
    expect(requests[0]?.ci).toBe('github');
  });

  it('passes a serverless --target and --output to monitor init', async () => {
    const requests: IMonitorInitRequest[] = [];
    await runCli(['monitor', 'init', '--target', 'gcp-cloud-run', '--output', 'deploy'], {
      init: (request) => {
        requests.push(request);
        return writtenOutcome;
      },
    });

    expect(requests).toEqual([
      { ci: 'gcp-cloud-run', checkDirectory: 'monitors', outputPath: 'deploy' },
    ]);
  });

  it('rejects --target together with --ci as a usage error', async () => {
    const { exitCode } = await runCli([
      'monitor',
      'init',
      '--target',
      'aws-lambda',
      '--ci',
      'github',
    ]);

    expect(exitCode).toBe(ExitCode.usage);
  });

  it('rejects an unknown --target for monitor init', async () => {
    const { exitCode } = await runCli(['monitor', 'init', '--target', 'heroku']);

    expect(exitCode).toBe(ExitCode.usage);
  });

  it('requires --target (or --ci) for monitor init, as a usage error and in its help', async () => {
    const { exitCode, stderr } = await runCli(['monitor', 'init']);
    const help = await runCli(['monitor', 'init', '--help']);

    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toBe(
      "error: required option '--target <target>' (or '--ci <target>') not specified\n",
    );
    expect(help.stdout).toMatch(
      /--target <target>\s+what to write the deploy files for \(required, here or as\s+--ci/,
    );
  });

  it('lists planned paths as would-write only under --dry-run', async () => {
    const dryRun = await runCli(['monitor', 'generate', '--dry-run'], {
      generate: () => Promise.resolve({ ...writtenOutcome, writtenPaths: [] }),
    });
    const refused = await runCli(['monitor', 'generate'], {
      generate: () =>
        Promise.resolve({ ...writtenOutcome, plannedPaths: [], writtenPaths: [], isFailing: true }),
    });

    expect(dryRun.stdout).toBe('Would write monitors/a.yml\n');
    expect(refused.stdout).not.toContain('Would write');
    expect(refused.exitCode).toBe(ExitCode.failed);
  });

  it('prints the worst-case request count', async () => {
    const { exitCode, stdout } = await runCli(
      ['monitor', 'bundle', '--target', 'aws-lambda', '--out', 'out'],
      { bundle: () => Promise.resolve(bundledOutcome) },
    );

    expect(exitCode).toBe(ExitCode.success);
    expect(stdout).toBe(
      'Wrote out/bundle-summary.json\n' +
        'Bundled 2 checks (5 steps, 1 script, 4 validators) for aws-lambda: 3 files, 3.0 MiB unzipped; one run makes at most 12 outbound requests.\n' +
        'Script fetches are not bounded and are not included in that count.\n',
    );
  });

  it('passes the bundle request with the prebuilt runtimes and the default output directory', async () => {
    const requests: IMonitorBundleRequest[] = [];

    const { exitCode } = await runCli(['monitor', 'bundle', '--target', 'cloudflare-workers'], {
      bundle: (request) => {
        requests.push(request);
        return Promise.resolve(bundledOutcome);
      },
    });

    expect(exitCode).toBe(ExitCode.success);
    expect(requests[0]).toMatchObject({
      target: MonitorBundleTarget.cloudflareWorkers,
      checkDirectory: 'monitors',
      outputDirectory: 'dist/monitor-cloudflare-workers',
    });
    expect(requests[0]?.buildSource.startDirectory).toBe('/work');
    expect(requests[0]?.runtimeDirectory.replaceAll('\\', '/')).toMatch(
      /packages\/monitor-runners\/dist\/runtime$/,
    );
  });

  it('requires --target for monitor bundle and exits 1 when the bundle is refused', async () => {
    const missing = await runCli(['monitor', 'bundle']);
    const refused = await runCli(['monitor', 'bundle', '--target', 'aws-lambda'], {
      bundle: () =>
        Promise.resolve({ ...bundledOutcome, writtenPaths: [], isFailing: true, summary: null }),
    });

    const help = await runCli(['monitor', 'bundle', '--help']);

    expect(missing.exitCode).toBe(ExitCode.usage);
    expect(help.stdout).toMatch(
      /--target <target>\s+the serverless runner to bundle for \(required\)/,
    );
    expect(refused.exitCode).toBe(ExitCode.failed);
    expect(refused.stdout).not.toContain('Bundled');
  });

  it('passes every --history, --out and --no-excerpts to monitor dashboard', async () => {
    const requests: IMonitorDashboardRequest[] = [];
    const dashboard: IMonitorCore['dashboard'] = (request) => {
      requests.push(request);
      return Promise.resolve(writtenOutcome);
    };
    const args = ['monitor', 'dashboard', '--history', 'h/default', '--history', 'h/eu-west'];

    const withExcerpts = await runCli([...args, '--out', 'site'], { dashboard });
    await runCli([...args, '--out', 'site', '--no-excerpts'], { dashboard });

    expect(withExcerpts.exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([
      { histories: ['h/default', 'h/eu-west'], outputPrefix: 'site', includesExcerpts: true },
      { histories: ['h/default', 'h/eu-west'], outputPrefix: 'site', includesExcerpts: false },
    ]);
  });

  it('requires --history and --out for monitor dashboard, and exits 1 when a page is not written', async () => {
    const noHistory = await runCli(['monitor', 'dashboard', '--out', 'site']);
    const noOut = await runCli(['monitor', 'dashboard', '--history', 'h']);
    const unwritten = await runCli(['monitor', 'dashboard', '--history', 'h', '--out', 'site'], {
      dashboard: () => Promise.resolve({ ...writtenOutcome, isFailing: true }),
    });

    expect(noHistory.exitCode).toBe(ExitCode.usage);
    expect(noHistory.stderr).toBe("error: required option '--history <store>' not specified\n");
    expect(noOut.exitCode).toBe(ExitCode.usage);
    expect(unwritten.exitCode).toBe(ExitCode.failed);
  });
});
