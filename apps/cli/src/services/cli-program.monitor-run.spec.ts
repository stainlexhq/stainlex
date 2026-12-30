import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { createStainlexCore, type IStainlexCore, stainlexVersion } from '@stainlex/core';
import {
  AlertChannelKind,
  DeliveryStatus,
  type IMonitorRunReport,
  type IMonitorRunRequest,
  type IMonitorState,
  type ISlackWebhookBody,
  MonitorCheckStatus,
  MonitorNotificationStatus,
  NodeHttpRequester,
} from '@stainlex/monitor';
import {
  createScriptedServer,
  FakeClock,
  FakeTimer,
  type IScriptedRoute,
  type IScriptedServerHandle,
  LoopbackOnlyHttpRequester,
  ScriptedAction,
  SecretSentinelScanner,
} from '@stainlex/monitor/test-support';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** One `stainlex monitor run` command line: its exit code and what it printed. */
interface IRunCliOutcome {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

/** The files of one spec's run: the check directory, the state file and the report file. */
interface IRunWorkspace {
  directory: string;
  statePath: string;
  reportPath: string;
}

/** A `stainless.yml` for the invoice API, its production environment at `__ORIGIN__`. */
const invoiceStainless = [
  'edition: 2026-01-30',
  'organization: { name: monitor-invoice }',
  'environments:',
  '  production: __ORIGIN__',
  'resources:',
  '  invoices:',
  '    models: { invoice: Invoice }',
  '    methods:',
  '      retrieve: get /invoices/{invoice_id}',
  'targets:',
  '  typescript: { package_name: monitor-invoice }',
  '',
].join('\n');

/** An OpenAPI document with one `GET /invoices/{invoice_id}` whose `Invoice.total` is a number. */
const invoiceOpenApi = [
  'openapi: 3.0.3',
  'info: { title: Invoices, version: 1.0.0 }',
  'paths:',
  '  /invoices/{invoice_id}:',
  '    get:',
  '      operationId: getInvoice',
  '      parameters:',
  '        - { name: invoice_id, in: path, required: true, schema: { type: string } }',
  '      responses:',
  "        '200':",
  '          description: The invoice.',
  '          content:',
  '            application/json:',
  "              schema: { $ref: '#/components/schemas/Invoice' }",
  'components:',
  '  schemas:',
  '    Invoice:',
  '      type: object',
  '      required: [total]',
  '      properties:',
  '        total: { type: number }',
  '',
].join('\n');

/** The run's time, from the fake clock. */
const now = new Date('2026-12-11T10:00:00.000Z');
const directories: string[] = [];
const stops: Array<() => Promise<void>> = [];
const sentinels = new SecretSentinelScanner(1);

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(stops.splice(0).map((stop) => stop()));
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** Builds the real core, its monitor on a fake clock and timer and a requester that reaches only loopback hosts. */
function buildCore(): IStainlexCore {
  const clock = new FakeClock(now);
  return createStainlexCore({
    clock,
    random: { nextFloat: () => 0.5 },
    monitorPartOverrides: {
      clock,
      monotonicClock: new FakeClock(),
      timer: new FakeTimer(clock),
      httpRequester: new LoopbackOnlyHttpRequester(new NodeHttpRequester(new FakeClock())),
      generatorVersion: stainlexVersion,
    },
  });
}

/** Runs `stainlex monitor run` against the real core. */
async function runCli(
  args: readonly string[],
  hostProcess = new FakeHostProcess(),
): Promise<IRunCliOutcome> {
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    buildCore,
    reporter,
    new ExitCodeService(),
    hostProcess,
  ).run(['node', 'stainlex', ...args], process.cwd());
  return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr };
}

/** Writes the check files into a new directory, with an optional state file. */
function writeWorkspace(
  files: Readonly<Record<string, string>>,
  state?: IMonitorState,
  parentDirectory: string = tmpdir(),
): IRunWorkspace {
  const root = mkdtempSync(join(parentDirectory, 'stainlex-monitor-run-'));
  directories.push(root);
  const directory = join(root, 'monitors');
  mkdirSync(directory);
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(directory, name), text);
  }
  const statePath = join(root, 'state.json');
  if (state !== undefined) {
    writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);
  }
  return { directory, statePath, reportPath: join(root, 'report.html') };
}

/** `monitor run --format json` over a workspace, with extra flags. */
function runMonitor(
  workspace: IRunWorkspace,
  extra: readonly string[] = [],
  hostProcess?: FakeHostProcess,
): Promise<IRunCliOutcome> {
  return runCli(
    [
      '--format',
      'json',
      'monitor',
      'run',
      '--dir',
      workspace.directory,
      '--state',
      workspace.statePath,
      '--report-file',
      workspace.reportPath,
      ...extra,
    ],
    hostProcess,
  );
}

/** A check that GETs a URL and asserts a 200, with extra top-level lines. */
function checkText(name: string, url: string, extra: readonly string[] = []): string {
  return [
    `name: ${name}`,
    ...extra,
    'steps:',
    '  - request:',
    '      method: GET',
    `      url: ${url}`,
    '    assert:',
    '      - source: status',
    '        is: equals',
    '        value: 200',
    '',
  ].join('\n');
}

/** Starts an invoice API whose `total` is a string, and writes a `matchesSchema` check, `stainless.yml` and OpenAPI document for it; returns the `monitor run` arguments. */
async function startInvoiceSchemaRun(): Promise<string[]> {
  const target = await startTarget([
    {
      method: 'GET',
      path: '/invoices/i1',
      responses: [{ action: ScriptedAction.respond, status: 200, body: { total: '84.00' } }],
    },
  ]);
  const workspace = writeWorkspace({
    'invoice.monitor.yml': [
      'name: invoice',
      'environment: production',
      'steps:',
      '  - request:',
      '      method: GET',
      '      path: /invoices/i1',
      '    assert:',
      '      - matchesSchema: true',
      '',
    ].join('\n'),
  });
  const root = dirname(workspace.directory);
  writeFileSync(join(root, 'stainless.yml'), invoiceStainless.replace('__ORIGIN__', target.origin));
  writeFileSync(join(root, 'openapi.yml'), invoiceOpenApi);
  return [
    'monitor',
    'run',
    '--dir',
    workspace.directory,
    '--state',
    workspace.statePath,
    '--config',
    join(root, 'stainless.yml'),
    '--spec',
    join(root, 'openapi.yml'),
    '--no-report-file',
    '--no-notify',
  ];
}

/** Starts a scripted server: `/ok` answers 200 and `/broken` 500, as often as asked; `extra` adds routes. */
async function startTarget(extra: IScriptedRoute[] = []): Promise<IScriptedServerHandle> {
  const answer = (status: number): IScriptedRoute['responses'] =>
    Array.from({ length: 10 }, () => ({ action: ScriptedAction.respond, status, body: {} }));
  const handle = await createScriptedServer().start([
    { method: 'GET', path: '/ok', responses: answer(200) },
    { method: 'GET', path: '/broken', responses: answer(500) },
    ...extra,
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** Starts a fake Slack whose `/hook` answers `status`, and points `SLACK_HOOK` at it. */
async function startSlack(status: number): Promise<IScriptedServerHandle> {
  const handle = await createScriptedServer().start([
    {
      method: 'POST',
      path: '/hook',
      responses: [{ action: ScriptedAction.respond, status, rawBody: 'ok' }],
    },
  ]);
  stops.push(() => handle.stop());
  vi.stubEnv('SLACK_HOOK', `${handle.origin}/hook`);
  return handle;
}

/** The Slack lines of a check that posts after every run. */
const slackEveryRun = ['notify: every-run', 'slack:', '  webhook: "{{env.SLACK_HOOK}}"'];

/** A state with one entry per name, each last run at `lastRunAt` and passing. */
function stateOf(entries: ReadonlyArray<readonly [string, string]>): IMonitorState {
  return {
    schemaVersion: 1,
    checks: entries.map(([name, lastRunAt]) => ({
      name,
      lastRunAt,
      lastStatus: MonitorCheckStatus.passed,
      consecutiveFailures: 0,
      failingSince: null,
      scheduleIntervalMs: 300_000,
    })),
  };
}

/** Points the GitHub Actions variables at a fake run of `acme/widgets` at `abc123`, checked out at `workspaceRoot`. */
function stubGithubRun(workspaceRoot: string): void {
  vi.stubEnv('GITHUB_ACTIONS', 'true');
  vi.stubEnv('GITHUB_SERVER_URL', 'https://git.example.test');
  vi.stubEnv('GITHUB_REPOSITORY', 'acme/widgets');
  vi.stubEnv('GITHUB_RUN_ID', '42');
  vi.stubEnv('GITHUB_SHA', 'abc123');
  vi.stubEnv('GITHUB_WORKSPACE', workspaceRoot);
}

/** The text of the one Slack message a fake Slack received. */
function readSlackText(slack: IScriptedServerHandle): string {
  return (JSON.parse(slack.listRecordedRequests()[0]?.body ?? '') as ISlackWebhookBody).text;
}

/** The text and attachments of the one Slack message a fake Slack received, as sent. */
function readSlackBody(slack: IScriptedServerHandle): string {
  return slack.listRecordedRequests()[0]?.body ?? '';
}

/** The checks a JSON run report ran, by name. */
function ranNames(stdout: string): string[] {
  return (JSON.parse(stdout) as IMonitorRunReport).checks.map(({ name }) => name);
}

/** The request fields of a run that rebuilds no dashboard. */
const noDashboard: Pick<IMonitorRunRequest, 'dashboard' | 'includesDashboardExcerpts'> = {
  dashboard: null,
  includesDashboardExcerpts: true,
};

/** A build source with no override. */
const plainBuildSource = {
  configOverride: null,
  specOverrides: [],
  isVerbose: false,
  allowRemoteRefs: false,
};

describe('stainlex monitor run (F48, task 941)', () => {
  it('runs the valid checks and reports the invalid file', async () => {
    const target = await startTarget();
    const workspace = writeWorkspace({
      'ok.monitor.yml': checkText('ok', `${target.origin}/ok`),
      'broken.monitor.yml': 'name: [not valid\n',
    });
    const { exitCode, stdout } = await runMonitor(workspace, ['--no-notify']);
    const report = JSON.parse(stdout) as IMonitorRunReport;
    expect(exitCode).toBe(ExitCode.failed);
    expect(report.checks.map(({ name, status }) => [name, status])).toEqual([
      ['ok', MonitorCheckStatus.passed],
    ]);
    expect(report.diagnostics.map(({ code }) => code)).toContain('Monitor/CheckFileInvalid');
    expect(readFileSync(workspace.reportPath, 'utf8')).toContain('Monitor/CheckFileInvalid');
  });

  it('runs only the named checks', async () => {
    const target = await startTarget();
    const workspace = writeWorkspace({
      'a.monitor.yml': checkText('a', `${target.origin}/ok`),
      'b.monitor.yml': checkText('b', `${target.origin}/ok`),
      'c.monitor.yml': checkText('c', `${target.origin}/ok`),
    });
    const { exitCode, stdout } = await runMonitor(workspace, ['c', 'a', '--no-notify']);
    expect(exitCode).toBe(ExitCode.success);
    expect(ranNames(stdout)).toEqual(['a', 'c']);
    expect(target.listRecordedRequests()).toHaveLength(2);
  });

  it('exits 2 with unknownCheck naming the unknown check', async () => {
    const target = await startTarget();
    const workspace = writeWorkspace({ 'a.monitor.yml': checkText('a', `${target.origin}/ok`) });
    const { exitCode, stderr } = await runMonitor(workspace, ['a', 'nope', '--no-notify']);
    expect(exitCode).toBe(ExitCode.usage);
    expect(stderr).toBe('error: No check named nope (known: a).\n');
    expect(target.listRecordedRequests()).toHaveLength(0);
    expect(existsSync(workspace.statePath)).toBe(false);
    await expect(
      buildCore().monitor.run(
        {
          names: ['nope'],
          isDueOnly: false,
          checkDirectory: workspace.directory,
          statePath: workspace.statePath,
          location: 'default',
          history: null,
          ...noDashboard,
          reportPath: null,
          overlapSkippedByName: new Map(),
          hostTimeLimitMs: null,
          environmentName: null,
          label: null,
          concurrency: 4,
          runnerIntervalMs: null,
          runnerLabel: null,
          isNotifying: false,
          repositoryRoot: workspace.directory,
          environment: {},
          buildSource: { ...plainBuildSource, startDirectory: workspace.directory },
        },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'unknownCheck', exitCode: 2, unknownNames: ['nope'] });
  });

  it('treats a check with no state entry as due', async () => {
    const target = await startTarget();
    const workspace = writeWorkspace(
      {
        'fresh.monitor.yml': checkText('fresh', `${target.origin}/ok`, [
          'schedule:',
          '  every: 5m',
        ]),
      },
      stateOf([]),
    );
    const { exitCode, stdout } = await runMonitor(workspace, ['--due', '--no-notify']);
    expect(exitCode).toBe(ExitCode.success);
    expect(ranNames(stdout)).toEqual(['fresh']);
    const state = JSON.parse(readFileSync(workspace.statePath, 'utf8')) as IMonitorState;
    expect(state.checks).toEqual([
      {
        name: 'fresh',
        lastRunAt: now.toISOString(),
        lastStatus: MonitorCheckStatus.passed,
        consecutiveFailures: 0,
        failingSince: null,
        scheduleIntervalMs: 300_000,
      },
    ]);
  });

  it('runs only due checks with --due', async () => {
    const target = await startTarget();
    const scheduled = (name: string): string =>
      checkText(name, `${target.origin}/ok`, ['schedule:', '  every: 5m']);
    const workspace = writeWorkspace(
      {
        'recent.monitor.yml': scheduled('recent'),
        'stale.monitor.yml': scheduled('stale'),
        'new.monitor.yml': scheduled('new'),
        'manual.monitor.yml': checkText('manual', `${target.origin}/ok`),
      },
      stateOf([
        ['recent', '2026-12-11T09:59:00.000Z'],
        ['stale', '2026-12-11T09:50:00.000Z'],
      ]),
    );
    const { exitCode, stdout } = await runMonitor(workspace, ['--due', '--no-notify']);
    expect(exitCode).toBe(ExitCode.success);
    expect(ranNames(stdout)).toEqual(['new', 'stale']);
    const state = JSON.parse(readFileSync(workspace.statePath, 'utf8')) as IMonitorState;
    expect(state.checks.map(({ name, lastRunAt }) => [name, lastRunAt])).toEqual([
      ['new', now.toISOString()],
      ['recent', '2026-12-11T09:59:00.000Z'],
      ['stale', now.toISOString()],
    ]);
  });

  it('sends nothing with --no-notify', async () => {
    const target = await startTarget();
    const slack = await startSlack(200);
    const workspace = writeWorkspace({
      'broken.monitor.yml': checkText('broken', `${target.origin}/broken`, slackEveryRun),
    });
    const { exitCode, stdout } = await runMonitor(workspace, ['--no-notify']);
    expect(exitCode).toBe(ExitCode.failed);
    expect(slack.listRecordedRequests()).toHaveLength(0);
    expect((JSON.parse(stdout) as IMonitorRunReport).notifications).toEqual([
      {
        webhook: '{{env.SLACK_HOOK}}',
        status: MonitorNotificationStatus.notSent,
        reason: 'not sent: --no-notify',
      },
    ]);
  });

  it('writes the state after a failed delivery', async () => {
    const target = await startTarget();
    const slack = await startSlack(500);
    const workspace = writeWorkspace({
      'broken.monitor.yml': checkText('broken', `${target.origin}/broken`, slackEveryRun),
    });
    const { exitCode } = await runMonitor(workspace);
    expect(exitCode).toBe(ExitCode.failed);
    expect(slack.listRecordedRequests()).toHaveLength(1);
    const state = JSON.parse(readFileSync(workspace.statePath, 'utf8')) as IMonitorState;
    expect(
      state.checks.map(({ name, lastStatus, consecutiveFailures }) => [
        name,
        lastStatus,
        consecutiveFailures,
      ]),
    ).toEqual([['broken', MonitorCheckStatus.failed, 1]]);
  });

  it('exits 1 when a delivery failed', async () => {
    const target = await startTarget();
    await startSlack(500);
    const workspace = writeWorkspace({
      'ok.monitor.yml': checkText('ok', `${target.origin}/ok`, slackEveryRun),
    });
    const { exitCode, stdout } = await runMonitor(workspace);
    const report = JSON.parse(stdout) as IMonitorRunReport;
    expect(exitCode).toBe(ExitCode.failed);
    expect(report.checks[0]?.status).toBe(MonitorCheckStatus.passed);
    expect(report.notifications).toEqual([
      {
        webhook: '{{env.SLACK_HOOK}}',
        status: MonitorNotificationStatus.failed,
        reason: 'Slack answered HTTP 500',
      },
    ]);
    expect(report.isFailing).toBe(true);
  });

  it('sends nothing and keeps the state when the run is interrupted', async () => {
    const target = await startTarget([
      { method: 'GET', path: '/hang', responses: [{ action: ScriptedAction.hang }] },
    ]);
    const slack = await startSlack(200);
    const previous = stateOf([['slow', '2026-12-11T09:00:00.000Z']]);
    const workspace = writeWorkspace(
      { 'slow.monitor.yml': checkText('slow', `${target.origin}/hang`, slackEveryRun) },
      previous,
    );
    const stateBefore = readFileSync(workspace.statePath, 'utf8');
    const hostProcess = new FakeHostProcess();
    const outcome = runMonitor(workspace, [], hostProcess);
    await vi.waitFor(() => expect(target.listRecordedRequests()).toHaveLength(1));
    hostProcess.emit('SIGINT');
    const { exitCode } = await outcome;
    expect(exitCode).toBe(ExitCode.interrupted);
    expect(slack.listRecordedRequests()).toHaveLength(0);
    expect(readFileSync(workspace.statePath, 'utf8')).toBe(stateBefore);
    expect(existsSync(workspace.reportPath)).toBe(false);
  });

  it('links View full run to the GitHub run URL from the environment', async () => {
    const target = await startTarget();
    const slack = await startSlack(200);
    const [secret = ''] = sentinels.values;
    vi.stubEnv('API_KEY', secret);
    const workspace = writeWorkspace({
      'broken.monitor.yml': checkText('broken', `${target.origin}/broken?key={{env.API_KEY}}`, [
        'slack:',
        '  webhook: "{{env.SLACK_HOOK}}"',
      ]),
    });
    stubGithubRun(dirname(workspace.directory));
    const { exitCode, stdout } = await runMonitor(workspace);
    const body = readSlackBody(slack);
    expect(exitCode).toBe(ExitCode.failed);
    expect(readSlackText(slack)).toBe(
      'Monitor run completed. <https://git.example.test/acme/widgets/actions/runs/42|View full run> · <https://git.example.test/acme/widgets/blob/abc123/monitors/broken.monitor.yml|Edit check>',
    );
    expect(body).toContain('GitHub Actions');
    expect(sentinels.scanTexts([body, stdout])).toEqual([]);
    expect(await sentinels.scanFiles([workspace.statePath, workspace.reportPath])).toEqual([]);
  });

  it('links Edit check by the repository path for a ./-prefixed --dir, and not for a check outside the repository', async () => {
    const target = await startTarget();
    const slack = await startSlack(200);
    // In `node_modules`, not the temporary directory: a `./` path cannot reach another Windows drive.
    const files = { 'ok.monitor.yml': checkText('ok', `${target.origin}/ok`, slackEveryRun) };
    const workspace = writeWorkspace(files, undefined, join(process.cwd(), 'node_modules'));
    const root = dirname(workspace.directory);
    stubGithubRun(root);
    const dottedDirectory = `./${relative(process.cwd(), workspace.directory).replaceAll('\\', '/')}`;
    await runMonitor({ ...workspace, directory: dottedDirectory });
    expect(readSlackText(slack)).toBe(
      'Monitor run completed. <https://git.example.test/acme/widgets/actions/runs/42|View full run> · <https://git.example.test/acme/widgets/blob/abc123/monitors/ok.monitor.yml|Edit check>',
    );
    const outside = await startSlack(200);
    stubGithubRun(join(root, 'elsewhere'));
    await runMonitor(workspace);
    expect(readSlackText(outside)).toBe(
      'Monitor run completed. <https://git.example.test/acme/widgets/actions/runs/42|View full run>',
    );
  });

  it('drops View full run under --no-report-file', async () => {
    const target = await startTarget();
    const slack = await startSlack(200);
    const workspace = writeWorkspace({
      'ok.monitor.yml': checkText('ok', `${target.origin}/ok`, slackEveryRun),
    });
    stubGithubRun(dirname(workspace.directory));
    await runMonitor(workspace, ['--no-report-file']);
    expect(readSlackText(slack)).toBe(
      'Monitor run completed. <https://git.example.test/acme/widgets/blob/abc123/monitors/ok.monitor.yml|Edit check>',
    );
    expect(existsSync(workspace.reportPath)).toBe(false);
  });

  it('reports a recovery after a failing run', async () => {
    const target = await startTarget();
    const failing: IMonitorState = {
      schemaVersion: 1,
      checks: [
        {
          name: 'healthy',
          lastRunAt: '2026-12-11T09:55:00.000Z',
          lastStatus: MonitorCheckStatus.failed,
          consecutiveFailures: 2,
          failingSince: '2026-12-11T09:50:00.000Z',
          scheduleIntervalMs: null,
        },
      ],
    };
    const files = {
      'healthy.monitor.yml': checkText('healthy', `${target.origin}/ok`, [
        'slack:',
        '  webhook: "{{env.SLACK_HOOK}}"',
      ]),
    };
    const slack = await startSlack(200);
    const workspace = writeWorkspace(files, failing);
    const { exitCode, stdout } = await runMonitor(workspace);
    expect(exitCode).toBe(ExitCode.success);
    expect((JSON.parse(stdout) as IMonitorRunReport).checks[0]?.recovered).toBe(true);
    const card = (JSON.parse(readSlackBody(slack)) as ISlackWebhookBody).attachments[0];
    expect(card?.fields?.find(({ title }) => title === 'Status')?.value).toBe(
      'Recovered (after 2 failed runs)',
    );
    const pretty = writeWorkspace(files, failing);
    const printed = await runCli([
      'monitor',
      'run',
      '--dir',
      pretty.directory,
      '--state',
      pretty.statePath,
      '--no-report-file',
      '--no-notify',
    ]);
    expect(printed.stdout).toContain('PASS healthy (0 ms, recovered)\n');
  });

  it('reports missed runs when the last run is older than twice the interval', async () => {
    const target = await startTarget();
    const files = {
      'stale.monitor.yml': checkText('stale', `${target.origin}/ok`, [
        'schedule:',
        '  every: 5m',
        'slack:',
        '  webhook: "{{env.SLACK_HOOK}}"',
      ]),
    };
    const previous = stateOf([['stale', '2026-12-11T09:30:00.000Z']]);
    const slack = await startSlack(200);
    const workspace = writeWorkspace(files, previous);
    const { exitCode, stdout } = await runMonitor(workspace);
    expect(exitCode).toBe(ExitCode.success);
    expect((JSON.parse(stdout) as IMonitorRunReport).checks[0]?.missedRuns).toBe(5);
    expect(readSlackText(slack)).toContain(
      '⚠️ Missed runs: *stale* last ran 2026-12-11 09:30 UTC, 30 min ago; about 5 runs missed (every 5m)',
    );
    const pretty = writeWorkspace(files, previous);
    const printed = await runCli([
      'monitor',
      'run',
      '--dir',
      pretty.directory,
      '--state',
      pretty.statePath,
      '--no-report-file',
      '--no-notify',
    ]);
    expect(printed.stdout).toContain('PASS stale (0 ms, about 5 runs missed)\n');
  });

  it('keeps the run and fails it with Monitor/ReportFileUnwritable when the report file cannot be written', async () => {
    const target = await startTarget();
    const workspace = writeWorkspace({ 'ok.monitor.yml': checkText('ok', `${target.origin}/ok`) });
    const reportPath = join(workspace.directory, 'ok.monitor.yml', 'report.html');
    const { exitCode, stdout } = await runMonitor({ ...workspace, reportPath }, ['--no-notify']);
    const report = JSON.parse(stdout) as IMonitorRunReport;
    expect(exitCode).toBe(ExitCode.failed);
    expect(report.checks[0]?.status).toBe(MonitorCheckStatus.passed);
    expect(report.diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Monitor/ReportFileUnwritable', 'error'],
    ]);
    expect(report.isFailing).toBe(true);
    expect(JSON.parse(readFileSync(workspace.statePath, 'utf8'))).toMatchObject({
      checks: [{ name: 'ok', lastStatus: MonitorCheckStatus.passed }],
    });
    expect(existsSync(`${reportPath}.tmp`)).toBe(false);
  });

  it('prints one line per check and the failure lines under pretty', async () => {
    const target = await startTarget();
    const workspace = writeWorkspace({
      'ok.monitor.yml': checkText('ok', `${target.origin}/ok`),
      'broken.monitor.yml': checkText('broken', `${target.origin}/broken`),
    });
    const { exitCode, stdout } = await runCli([
      'monitor',
      'run',
      '--dir',
      workspace.directory,
      '--state',
      workspace.statePath,
      '--no-report-file',
      '--no-notify',
    ]);
    const lines = stdout.split('\n');
    expect(exitCode).toBe(ExitCode.failed);
    expect(lines[0]).toBe('FAIL broken (0 ms)');
    expect(lines[1]).toMatch(/^ {2}broken failed at step 1 of 1: .+ \(attempt 1 of 1\)$/);
    expect(stdout).toContain('  • status equals 200: expected equals 200, got 500');
    expect(stdout).toContain('  • Response: 500 in 0 ms');
    expect(stdout).toContain('PASS ok (0 ms)');
    expect(stdout).toContain(
      '1 of 2 checks passed, 1 failed, 0 skipped; Slack: 0 sent, 0 failed\n',
    );
    expect(existsSync(workspace.reportPath)).toBe(false);
  });

  it('prints a failed matchesSchema as its schema error alone', async () => {
    const { stdout } = await runCli(await startInvoiceSchemaRun());
    expect(stdout).toContain('  • matchesSchema: at /total: expected number, got "84.00"');
    expect(stdout).not.toContain('expected matchesSchema');
  });

  it('prints the JUnit XML under --format junit', async () => {
    const target = await startTarget();
    const workspace = writeWorkspace({
      'ok.monitor.yml': checkText('ok', `${target.origin}/ok`),
      'broken.monitor.yml': checkText('broken', `${target.origin}/broken`),
    });
    const { exitCode, stdout } = await runCli([
      '--format',
      'junit',
      'monitor',
      'run',
      '--dir',
      workspace.directory,
      '--state',
      workspace.statePath,
      '--no-report-file',
      '--no-notify',
    ]);
    expect(exitCode).toBe(ExitCode.failed);
    expect(stdout.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<testsuites ')).toBe(true);
    expect(stdout).toContain('<testsuite name="broken" tests="1" failures="1"');
    expect(stdout).toContain('<testsuite name="ok" tests="1" failures="0"');
    expect(stdout).toContain('type="assertion"');
    expect(stdout.endsWith('</testsuites>\n')).toBe(true);
  });
});

describe('stainlex monitor with a missing --dir (release 0.1)', () => {
  it.each([
    [['run', '--no-notify']],
    [['init', '--target', 'github']],
    [['bundle', '--target', 'cloudflare-workers']],
  ])('monitor %j with a missing --dir exits 2 naming the directory', async (command) => {
    const missing = join(writeWorkspace({}).directory, 'nothere');
    const { exitCode, stdout, stderr } = await runCli(['monitor', ...command, '--dir', missing]);
    expect(exitCode).toBe(ExitCode.usage);
    expect(stdout).toBe('');
    expect(stderr).toBe(
      `error: No checks directory at ${missing}. Create it, or name another with --dir.\n`,
    );
  });
});

describe('stainlex monitor run with an undelivered email (M17 task 1223)', () => {
  const channels = [
    'channels:',
    '  oncall:',
    '    email: { smtp: "{{env.SMTP_URL}}", from: "monitor@example.test", to: ["team@example.test"] }',
    '',
  ].join('\n');

  /**
   * A passing check that mails after every run, to an SMTP relay that refuses the connection; the relay's password is
   * the sentinel, and the run keeps its history in `<workspace root>/history`.
   */
  async function runWithRefusedEmail(): Promise<IRunCliOutcome & IRunWorkspace> {
    const target = await startTarget();
    const [secret = ''] = sentinels.values;
    vi.stubEnv('SMTP_URL', `smtp://monitor:${secret}@127.0.0.1:1`);
    const workspace = writeWorkspace({
      'config.yml': channels,
      'ok.monitor.yml': checkText('ok', `${target.origin}/ok`, [
        'notify: every-run',
        'alerts: [oncall]',
      ]),
    });
    const history = join(dirname(workspace.directory), 'history');
    return { ...workspace, ...(await runMonitor(workspace, ['--history', history])) };
  }

  it('exits 1 when an email was not delivered', async () => {
    const { exitCode, stdout } = await runWithRefusedEmail();
    const report = JSON.parse(stdout) as IMonitorRunReport;
    expect(report.checks[0]?.status).toBe(MonitorCheckStatus.passed);
    expect(report.deliveries?.map(({ kind, status }) => [kind, status])).toEqual([
      [AlertChannelKind.email, DeliveryStatus.failed],
    ]);
    expect(exitCode).toBe(ExitCode.failed);
  });

  it('writes one stderr line per failed delivery', async () => {
    const { stderr } = await runWithRefusedEmail();
    const lines = stderr.split('\n').filter((line) => line !== '');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(
      /^error: delivery failed: channel oncall, kind email, status failed, reason: .+/,
    );
  });

  it('keeps the SMTP secret out of stderr, the report, the state and the run history (M17 sentinel sweep)', async () => {
    const run = await runWithRefusedEmail();
    expect(run.stderr).toContain('error: delivery failed: channel oncall');
    const historyFiles = readdirSync(join(dirname(run.directory), 'history'), {
      recursive: true,
      withFileTypes: true,
    })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));
    expect(historyFiles.length).toBeGreaterThan(0);
    expect(sentinels.scanTexts([run.stderr, run.stdout])).toEqual([]);
    expect(await sentinels.scanFiles([run.statePath, run.reportPath, ...historyFiles])).toEqual([]);
  });
});

describe('stainlex monitor run with a failing heartbeat (M17 task 1230)', () => {
  it('keeps the exit code when the ping fails and writes one stderr line', async () => {
    const target = await startTarget([
      {
        method: 'GET',
        path: '/hb/ping',
        responses: Array.from({ length: 2 }, () => ({
          action: ScriptedAction.respond,
          status: 503,
          body: {},
        })),
      },
    ]);
    vi.stubEnv('HB_URL', `${target.origin}/hb/ping`);
    const workspace = writeWorkspace({
      'config.yml': 'heartbeat: { url: "{{env.HB_URL}}" }\n',
      'ok.monitor.yml': checkText('ok', `${target.origin}/ok`),
    });

    const { exitCode, stdout, stderr } = await runMonitor(workspace);

    const report = JSON.parse(stdout) as IMonitorRunReport;
    expect(report.heartbeat?.url).toBe('{{env.HB_URL}}');
    expect(exitCode).toBe(ExitCode.success);
    expect(stderr).toBe(
      'warning: heartbeat failed: url {{env.HB_URL}}, reason: the heartbeat URL answered HTTP 503\n',
    );
  });
});
