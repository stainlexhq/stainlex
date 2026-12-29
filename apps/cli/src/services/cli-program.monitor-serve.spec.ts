import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStainlexCore, type IStainlexCore, stainlexVersion } from '@stainlex/core';
import {
  AjvCompilingValidatorSource,
  JsonFileMonitorStateStore,
  FileRunReportStore,
  type ISlackWebhookBody,
  MonitorCheckStatus,
  NodeHttpRequester,
  parseMonitorStateText,
} from '@stainlex/monitor';
import {
  createScriptedServer,
  FakeClock,
  type IScriptedServerHandle,
  LoopbackOnlyHttpRequester,
  RetryOnlyTimer,
  ScriptedAction,
  SecretSentinelScanner,
} from '@stainlex/monitor/test-support';
import { createGcsClient, FakeGcsServer } from '@stainlex/monitor-runners/test-support';
import {
  GcsMonitorStateStore,
  GcsRunReportStore,
  LazyAwsSdkS3ObjectClient,
  RoutingMonitorStateStore,
  RoutingRunReportStore,
  S3RunReportStore,
} from '@stainlex/monitor-runners';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** The checkout, where `pnpm seed:deno` puts Deno and its cache. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const seededDeno = join(
  repositoryRoot,
  '.cache',
  'deno',
  process.platform === 'win32' ? 'deno.exe' : 'deno',
);
const seededDenoDirectory = join(repositoryRoot, '.cache', 'deno-dir');
const driftFixture = join(repositoryRoot, 'test', 'fixtures', 'monitor', 'drift');
const webhookVariable = 'F48_SLACK_WEBHOOK';
const tokenVariable = 'F48_API_TOKEN';
const scanner = new SecretSentinelScanner(1);
const [apiToken = ''] = scanner.values;
const now = new Date('2026-12-12T10:00:00.000Z');
const directories: string[] = [];
const stops: Array<() => Promise<void>> = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(stops.splice(0).map((stop) => stop()));
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/** Picks a port nothing listens on: bind port 0, read it, release it. */
async function pickFreePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => {
    probe.listen(0, '127.0.0.1', resolve);
  });
  const address = probe.address();
  await new Promise<void>((resolve) => {
    probe.close(() => resolve());
  });
  return typeof address === 'object' && address !== null ? address.port : 0;
}

/** The real core and the fake Cloud Storage it keeps its state and reports in, with the clock the run reads. */
interface ICoreHarness {
  core: IStainlexCore;
  gcs: FakeGcsServer;
  clock: FakeClock;
}

/** Starts the Cloud Storage fake and the real core, whose stores route `gs://` paths to it. */
async function startCore(): Promise<ICoreHarness> {
  const gcs = new FakeGcsServer();
  const origin = await gcs.start();
  stops.push(() => gcs.stop());
  const client = createGcsClient(origin);
  const validators = new AjvCompilingValidatorSource();
  const clock = new FakeClock(now);
  const core = createStainlexCore({
    clock,
    random: { nextFloat: () => 0.5 },
    monitorPartOverrides: {
      clock,
      monotonicClock: new FakeClock(),
      timer: new RetryOnlyTimer(clock),
      httpRequester: new LoopbackOnlyHttpRequester(new NodeHttpRequester(new FakeClock())),
      generatorVersion: stainlexVersion,
      stateStore: new RoutingMonitorStateStore(
        new GcsMonitorStateStore(client, validators),
        new JsonFileMonitorStateStore(validators),
      ),
      reportStore: new RoutingRunReportStore(
        new GcsRunReportStore(client),
        new S3RunReportStore(
          new LazyAwsSdkS3ObjectClient({ read: (): Record<string, string> => ({}) }),
        ),
        new FileRunReportStore(),
      ),
    },
  });
  return { core, gcs, clock };
}

/** Writes a check that GETs `url` (a full URL or a path of the environment's base URL), and `extra` files. */
function writeChecks(url: string, extra: Readonly<Record<string, string>> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-monitor-serve-'));
  directories.push(root);
  const directory = join(root, 'monitors');
  mkdirSync(directory);
  const target = url.startsWith('/') ? `path: ${url}` : `url: ${url}`;
  writeFileSync(
    join(directory, 'one.monitor.yml'),
    [
      'name: one',
      'schedule: { every: 1h }',
      'steps:',
      '  - request:',
      '      method: GET',
      `      ${target}`,
      '    assert:',
      '      - source: status',
      '        is: equals',
      '        value: 200',
      '',
    ].join('\n'),
  );
  for (const [name, text] of Object.entries(extra)) {
    writeFileSync(join(directory, name), text);
  }
  return directory;
}

/** Starts a target that answers `/ok` with 200 and `/hang` never. */
async function startTarget(): Promise<IScriptedServerHandle> {
  const handle = await createScriptedServer().start([
    {
      method: 'GET',
      path: '/ok',
      responses: Array.from({ length: 5 }, () => ({
        action: ScriptedAction.respond,
        status: 200,
        body: {},
      })),
    },
    { method: 'GET', path: '/hang', responses: [{ action: ScriptedAction.hang }] },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** Starts `monitor serve` against the real core, returning its origin and the outcome of the command. */
async function startServe(
  core: IStainlexCore,
  directory: string,
  hostProcess: FakeHostProcess,
  extra: readonly string[] = [],
): Promise<{ origin: string; exitCode: Promise<number>; reporter: CapturingReporter }> {
  const port = await pickFreePort();
  const reporter = new CapturingReporter();
  const exitCode = new CliProgramService(
    () => core,
    reporter,
    new ExitCodeService(),
    hostProcess,
  ).run(
    [
      'node',
      'stainlex',
      'monitor',
      'serve',
      '--port',
      String(port),
      '--dir',
      directory,
      '--state',
      'gs://bucket/state.json',
      '--report-prefix',
      'gs://bucket/reports',
      ...extra,
    ],
    process.cwd(),
  );
  const origin = `http://127.0.0.1:${port}`;
  await vi.waitFor(async () => {
    expect((await fetch(`${origin}/nothing`)).status).toBe(404);
  });
  return { origin, exitCode, reporter };
}

describe('stainlex monitor serve (F48, M16 task 1041)', () => {
  it('runs once per POST /run and answers the totals', async () => {
    const target = await startTarget();
    const { core, gcs } = await startCore();
    const hostProcess = new FakeHostProcess();
    const { origin, exitCode } = await startServe(
      core,
      writeChecks(`${target.origin}/ok`),
      hostProcess,
    );
    const response = await fetch(`${origin}/run`, { method: 'POST' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      checks: 1,
      failed: 0,
      messagesSent: 0,
      deliveriesFailed: 0,
      isLeaseHeld: false,
    });
    expect(target.listRecordedRequests()).toHaveLength(1);
    expect(gcs.textOf('bucket', 'state.json')).toContain('"one"');
    expect(gcs.namesUnder('bucket', 'reports/')).toHaveLength(1);
    hostProcess.emit('SIGTERM');
    await exitCode;
  });

  it('names the location after the runner on the run report, and refuses a bad one', async () => {
    const target = await startTarget();
    const { core, gcs } = await startCore();
    const hostProcess = new FakeHostProcess();
    const { origin, exitCode } = await startServe(
      core,
      writeChecks(`${target.origin}/ok`),
      hostProcess,
      ['--location', 'eu-west'],
    );
    await fetch(`${origin}/run`, { method: 'POST' });
    const [reportName = ''] = gcs.namesUnder('bucket', 'reports/');
    expect(gcs.textOf('bucket', reportName)).toContain('(eu-west)');
    hostProcess.emit('SIGTERM');
    await exitCode;
    const refused = await new CliProgramService(
      () => core,
      new CapturingReporter(),
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', 'monitor', 'serve', '--location', 'EU West'], process.cwd());
    expect(refused).toBe(ExitCode.usage);
  });

  it('runs every check in the environment the deploy names', async () => {
    const local = await startTarget();
    const staging = await startTarget();
    const { core } = await startCore();
    vi.stubEnv('STAINLEX_MONITOR_ENVIRONMENT', 'staging');
    const environments = [
      'environments:',
      `  local: { baseUrl: ${local.origin} }`,
      `  staging: { baseUrl: ${staging.origin} }`,
      '',
    ].join('\n');
    const hostProcess = new FakeHostProcess();
    const directory = writeChecks('/ok', { 'environments.yml': environments });
    const { origin, exitCode } = await startServe(core, directory, hostProcess);
    await fetch(`${origin}/run`, { method: 'POST' });
    expect(staging.listRecordedRequests()).toHaveLength(1);
    expect(local.listRecordedRequests()).toHaveLength(0);
    hostProcess.emit('SIGTERM');
    await exitCode;
  });

  it('abandons the run on SIGTERM and writes nothing', async () => {
    const target = await startTarget();
    const { core, gcs } = await startCore();
    const hostProcess = new FakeHostProcess();
    const { origin, exitCode } = await startServe(
      core,
      writeChecks(`${target.origin}/hang`),
      hostProcess,
    );
    const run = fetch(`${origin}/run`, { method: 'POST' }).catch(() => null);
    await vi.waitFor(() => expect(target.listRecordedRequests()).toHaveLength(1));
    hostProcess.emit('SIGTERM');
    await run;
    await exitCode;
    expect(gcs.textOf('bucket', 'state.json')).toBeUndefined();
    expect(gcs.namesUnder('bucket', 'reports/')).toEqual([]);
    expect(gcs.requests.filter(({ method }) => method === 'POST' || method === 'PUT')).toEqual([]);
  });

  it('writes one stderr line per failed delivery, with no secret in it (M17 sentinel sweep)', async () => {
    const target = await startTarget();
    const { core, gcs } = await startCore();
    vi.stubEnv('SMTP_URL', `smtp://monitor:${apiToken}@127.0.0.1:1`);
    const channels = [
      'channels:',
      '  oncall:',
      '    email: { smtp: "{{env.SMTP_URL}}", from: "monitor@example.test", to: ["team@example.test"] }',
      '    default: true',
      '',
    ].join('\n');
    const directory = writeChecks(`${target.origin}/ok`, { 'config.yml': channels });
    const directoryCheck = join(directory, 'one.monitor.yml');
    writeFileSync(
      directoryCheck,
      readFileSync(directoryCheck, 'utf8').replace('name: one\n', 'name: one\nnotify: every-run\n'),
    );
    const hostProcess = new FakeHostProcess();
    const { origin, exitCode, reporter } = await startServe(core, directory, hostProcess);
    const response = await fetch(`${origin}/run`, { method: 'POST' });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ deliveriesFailed: 1 });
    hostProcess.emit('SIGTERM');
    await exitCode;
    expect(reporter.stderr).toMatch(
      /^error: delivery failed: channel oncall, kind email, status failed, reason: .+\n$/,
    );
    expect(scanner.scanTexts([reporter.stderr, reporter.stdout, ...readStoredTexts(gcs)])).toEqual(
      [],
    );
  });
});

/** Writes check files, and the files they need beside them, into a fresh directory. */
function writeCheckFiles(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-monitor-serve-'));
  directories.push(root);
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(root, name), text);
  }
  return root;
}

/** Starts a scripted server whose `POST /hook` accepts `count` Slack messages. */
async function startSlack(count: number): Promise<IScriptedServerHandle> {
  const handle = await createScriptedServer().start([
    {
      method: 'POST',
      path: '/hook',
      responses: Array.from({ length: count }, () => ({
        action: ScriptedAction.respond,
        status: 200,
        body: 'ok',
      })),
    },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** The check that GETs `<origin>/health`, sends the sentinel token, and posts to the Slack webhook. */
function healthCheckText(origin: string): string {
  return [
    'name: health',
    'schedule: { every: 1m }',
    'retries: 0',
    'slack:',
    `  webhook: '{{env.${webhookVariable}}}'`,
    'steps:',
    '  - request:',
    '      method: GET',
    `      url: ${origin}/health`,
    '      headers:',
    `        authorization: 'Bearer {{env.${tokenVariable}}}'`,
    '    assert:',
    '      - { source: json, path: "$.status", is: equals, value: ok }',
    '',
  ].join('\n');
}

/** The `Status` field of the card a Slack body carries. */
function readCardStatus(body: string): string | undefined {
  const [card] = (JSON.parse(body) as ISlackWebhookBody).attachments;
  return card?.fields?.find((field) => field.title === 'Status')?.value;
}

/** Reads the stored state with the validator `monitor serve` uses. */
function readStoredState(gcs: FakeGcsServer): ReturnType<typeof parseMonitorStateText> {
  return parseMonitorStateText(
    gcs.textOf('bucket', 'state.json') ?? '',
    new AjvCompilingValidatorSource().state(),
  );
}

/** A target whose `GET /ok` holds its answer until `release` is called, so nothing depends on timing. */
interface IGatedTarget {
  origin: string;
  /** Resolves once `GET /ok` has arrived. */
  arrived: Promise<void>;
  /** How many requests the target has received. */
  hits: () => number;
  /** Lets the held answer go out. */
  release: () => void;
  stop: () => Promise<void>;
}

/** Starts the gated target on a loopback port. */
async function startGatedTarget(): Promise<IGatedTarget> {
  let hitCount = 0;
  let release: () => void = () => undefined;
  let markArrived: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const arrived = new Promise<void>((resolve) => {
    markArrived = resolve;
  });
  const server = createHttpServer((request, response) => {
    request.resume();
    hitCount += 1;
    markArrived();
    void gate.then(() => response.writeHead(200, { 'Content-Type': 'application/json' }).end('{}'));
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    origin: `http://127.0.0.1:${port}`,
    arrived,
    hits: () => hitCount,
    release,
    stop: async (): Promise<void> => {
      release();
      server.closeAllConnections();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
    },
  };
}

/** Every text a run leaves in Cloud Storage: the state and each report. */
function readStoredTexts(gcs: FakeGcsServer): string[] {
  return [
    gcs.textOf('bucket', 'state.json') ?? '',
    ...gcs.namesUnder('bucket', 'reports/').map((name) => gcs.textOf('bucket', name) ?? ''),
  ];
}

describe('stainlex monitor serve, Cloud Run acceptance (F48, M16 task 1043)', () => {
  it('m16-cloud-run-acceptance-1: POST /run twice: failure then recovered, the generation advanced', async () => {
    const passing = { action: ScriptedAction.respond, status: 200, body: { status: 'ok' } };
    const failing = {
      action: ScriptedAction.respond,
      status: 200,
      body: { status: 'degraded', token: apiToken },
    };
    const target = await createScriptedServer().start([
      { method: 'GET', path: '/health', responses: [failing, passing] },
    ]);
    stops.push(() => target.stop());
    const slack = await startSlack(2);
    const webhookUrl = `${slack.origin}/hook`;
    vi.stubEnv(webhookVariable, webhookUrl);
    vi.stubEnv(tokenVariable, apiToken);
    const { core, gcs, clock } = await startCore();
    const hostProcess = new FakeHostProcess();
    const directory = writeCheckFiles({ 'health.monitor.yml': healthCheckText(target.origin) });
    const { origin, exitCode } = await startServe(core, directory, hostProcess);

    const failedRun = await fetch(`${origin}/run`, { method: 'POST' });
    const failedBody = await failedRun.text();
    const stateAfterFailure = readStoredState(gcs).state.checks;
    clock.advance(60_000);
    const recoveredRun = await fetch(`${origin}/run`, { method: 'POST' });
    const recoveredBody = await recoveredRun.text();

    expect(failedRun.status).toBe(200);
    expect(JSON.parse(failedBody)).toEqual({
      checks: 1,
      failed: 1,
      messagesSent: 1,
      deliveriesFailed: 0,
      isLeaseHeld: false,
    });
    expect(stateAfterFailure).toEqual([
      {
        name: 'health',
        lastRunAt: now.toISOString(),
        lastStatus: MonitorCheckStatus.failed,
        consecutiveFailures: 1,
        failingSince: now.toISOString(),
        scheduleIntervalMs: 60_000,
        outages: [
          { startedAt: now.toISOString(), endedAt: null, failedRuns: 1, isSlowOnly: false },
        ],
      },
    ]);
    expect(recoveredRun.status).toBe(200);
    expect(JSON.parse(recoveredBody)).toEqual({
      checks: 1,
      failed: 0,
      messagesSent: 1,
      deliveriesFailed: 0,
      isLeaseHeld: false,
    });
    expect(readStoredState(gcs).state.checks).toEqual([
      {
        name: 'health',
        lastRunAt: new Date(now.getTime() + 60_000).toISOString(),
        lastStatus: MonitorCheckStatus.passed,
        consecutiveFailures: 0,
        failingSince: null,
        scheduleIntervalMs: 60_000,
        outages: [
          {
            startedAt: now.toISOString(),
            endedAt: new Date(now.getTime() + 60_000).toISOString(),
            failedRuns: 1,
            isSlowOnly: false,
          },
        ],
      },
    ]);
    const posts = slack.listRecordedRequests();
    expect(posts.map((post) => readCardStatus(post.body))).toEqual([
      'Failed',
      expect.stringMatching(/^Recovered/),
    ]);
    const stateWrites = gcs.requests.filter(
      ({ method, query }) => method === 'POST' && query.get('name') === 'state.json',
    );
    expect(stateWrites.map(({ query }) => query.get('ifGenerationMatch'))).toEqual([
      '0',
      expect.stringMatching(/^[1-9]\d*$/),
    ]);
    expect(gcs.namesUnder('bucket', 'reports/')).toHaveLength(2);
    const stored = readStoredTexts(gcs);
    const exposed = [...stored, failedBody, recoveredBody, ...posts.map((post) => post.body)];
    expect(scanner.scanTexts(exposed)).toEqual([]);
    expect(
      [...stored, failedBody, recoveredBody].filter((text) => text.includes(webhookUrl)),
    ).toEqual([]);
    hostProcess.emit('SIGTERM');
    await exitCode;
  });

  it('m16-cloud-run-acceptance-2: a second POST /run answers 429; a changed generation gives StateConflict and no overwrite', async () => {
    const target = await startGatedTarget();
    try {
      const { core, gcs } = await startCore();
      const hostProcess = new FakeHostProcess();
      const { origin, exitCode } = await startServe(
        core,
        writeChecks(`${target.origin}/ok`),
        hostProcess,
      );

      const firstRun = fetch(`${origin}/run`, { method: 'POST' });
      await target.arrived;
      const secondRun = await fetch(`${origin}/run`, { method: 'POST' });
      const concurrentText = 'written by another runner';
      gcs.seed('bucket', 'state.json', concurrentText);
      target.release();
      const firstResponse = await firstRun;

      expect(secondRun.status).toBe(429);
      expect(target.hits()).toBe(1);
      expect(firstResponse.status).toBe(200);
      expect(gcs.textOf('bucket', 'state.json')).toBe(concurrentText);
      const [reportName = ''] = gcs.namesUnder('bucket', 'reports/');
      expect(gcs.textOf('bucket', reportName)).toContain('Monitor/StateConflict');
      hostProcess.emit('SIGTERM');
      await exitCode;
    } finally {
      await target.stop();
    }
  });

  it('m16-cloud-run-acceptance-3: a scripted check and a matchesSchema check pass through monitor serve', async ({
    skip,
  }) => {
    skip(!existsSync(seededDeno), 'Deno not seeded; run pnpm seed:deno');
    vi.stubEnv('STAINLEX_TOOLCHAIN_DENO', seededDeno);
    vi.stubEnv('STAINLEX_DENO_DIR', seededDenoDirectory);
    const target = await createScriptedServer().start([
      {
        method: 'GET',
        path: '/items/7',
        responses: [{ action: ScriptedAction.respond, status: 200, body: {} }],
      },
      {
        method: 'GET',
        path: '/accounts/a1',
        responses: [
          { action: ScriptedAction.respond, status: 200, body: { owner: { id: 'abc' } } },
        ],
      },
    ]);
    stops.push(() => target.stop());
    const directory = writeCheckFiles({
      'scripted.monitor.yml': [
        'name: scripted',
        'schedule: { every: 1h }',
        'steps:',
        '  - request:',
        '      method: GET',
        `      url: ${target.origin}/items/{{itemId}}`,
        '    scripts:',
        '      before: "variables.set(\'itemId\', String(6 + 1));"',
        '      after: "assert.equal(response.status, 200); log(\'script-ran\');"',
        '',
      ].join('\n'),
      'schema.monitor.yml': [
        'name: schema',
        'schedule: { every: 1h }',
        'environment: production',
        'steps:',
        '  - request:',
        '      method: GET',
        '      path: /accounts/a1',
        '    assert:',
        '      - matchesSchema: true',
        '',
      ].join('\n'),
    });
    copyFileSync(join(driftFixture, 'openapi.yml'), join(directory, 'openapi.yml'));
    writeFileSync(
      join(directory, 'stainlex.yml'),
      readFileSync(join(driftFixture, 'stainlex.yml'), 'utf8').replace('__ORIGIN__', target.origin),
    );
    const { core, gcs } = await startCore();
    const hostProcess = new FakeHostProcess();
    const { origin, exitCode } = await startServe(core, directory, hostProcess, [
      '--config',
      join(directory, 'stainlex.yml'),
      '--spec',
      join(directory, 'openapi.yml'),
    ]);

    const response = await fetch(`${origin}/run`, { method: 'POST' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      checks: 2,
      failed: 0,
      messagesSent: 0,
      deliveriesFailed: 0,
      isLeaseHeld: false,
    });
    expect(
      target
        .listRecordedRequests()
        .map((request) => request.path)
        .sort(),
    ).toEqual(['/accounts/a1', '/items/7']);
    expect(
      readStoredState(gcs).state.checks.map((check) => [check.name, check.lastStatus]),
    ).toEqual([
      ['schema', MonitorCheckStatus.passed],
      ['scripted', MonitorCheckStatus.passed],
    ]);
    const [reportName = ''] = gcs.namesUnder('bucket', 'reports/');
    expect(gcs.textOf('bucket', reportName)).toContain('script-ran');
    hostProcess.emit('SIGTERM');
    await exitCode;
  }, 60_000);
});
