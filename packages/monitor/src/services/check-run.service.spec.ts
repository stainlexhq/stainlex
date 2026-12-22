import {
  createConformanceModule,
  ScriptedAction,
  type IScriptedResponse,
  type IScriptedServerHandle,
} from '@stainlex/conformance';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterEach, describe, expect, it } from 'vitest';

import { SpecPointerService } from '@stainlex/openapi';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { ICheckExecution } from '../interfaces/i-check-execution.js';
import type { ICheckRunContext } from '../interfaces/i-check-run-context.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import { FakeClock, FakeTimer } from '../test-support/fake-time.spec-support.js';
import { LoopbackOnlyHttpRequester } from '../test-support/loopback-only.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckRunService } from './check-run.service.js';
import { NodeHttpRequester } from './node.http-requester.js';
import { StepExecutorService } from './step-executor.service.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';

const { scriptedServer } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);
const stops: Array<() => Promise<void>> = [];
const signal = new AbortController().signal;

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Starts a scripted server whose two routes answer in the order given. */
async function startServer(
  first: IScriptedResponse[],
  second: IScriptedResponse[],
): Promise<IScriptedServerHandle> {
  const handle = await scriptedServer.start([
    { method: 'GET', path: '/first', responses: first },
    { method: 'GET', path: '/second', responses: second },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** Loads the one check of a check-file text. */
function loadCheck(text: string): ILoadedCheck {
  const [check] = buildCheckFileLoader().load(
    writeMonitorDirectory({ 'flow.monitor.yml': text }),
  ).checks;
  if (check === undefined) {
    throw new Error('the check file did not load');
  }
  return check;
}

/** A two-step check: `/first` sends `{{token}}` and extracts a new one, `/second` must answer 200. */
function twoStepCheck(origin: string, retries: number): ILoadedCheck {
  return loadCheck(
    [
      'name: flow',
      `retries: ${retries}`,
      'variables:',
      '  token: initial',
      'steps:',
      '  - request:',
      '      method: GET',
      `      url: ${origin}/first`,
      '      headers:',
      '        x-token: "{{token}}"',
      '    extract:',
      '      - from: json',
      '        path: $.token',
      '        as: token',
      '  - request:',
      '      method: GET',
      `      url: ${origin}/second`,
      '    assert:',
      '      - source: status',
      '        is: equals',
      '        value: 200',
      '',
    ].join('\n'),
  );
}

/** A run context with no environment, no SDK model and an empty pre-flight. */
function contextOf(): ICheckRunContext {
  return {
    preflight: {
      baseUrl: null,
      missingEnvironmentNames: [],
      redactionSet: { secrets: [] },
      allowedHosts: [],
      diagnostics: [],
    },
    environment: {},
    environmentConfig: null,
    apiModel: null,
    validatorSource: new AjvCompilingValidatorSource(),
    schemaCache: new Map(),
  };
}

/** Runs a check on a real loopback requester with a fake clock and timer. */
async function runCheck(check: ILoadedCheck, clock = new FakeClock()): Promise<ICheckExecution> {
  const timer = new FakeTimer(clock);
  const runner = new CheckRunService(
    new StepExecutorService(
      new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock)),
      timer,
      new RefusingScriptSandbox(),
      new SpecPointerService(),
    ),
    timer,
    clock,
    '1.2.3',
  );
  return runner.runCheck(check, contextOf(), signal);
}

const okToken = (token: string): IScriptedResponse => ({
  action: ScriptedAction.respond,
  status: 200,
  body: { token },
});
const status = (code: number): IScriptedResponse => ({
  action: ScriptedAction.respond,
  status: code,
  body: {},
});

describe('CheckRunService (F48, task 936)', () => {
  it('passes on the second attempt and records attempts: 2', async () => {
    const handle = await startServer([okToken('a'), okToken('b')], [status(500), status(200)]);
    const { result } = await runCheck(twoStepCheck(handle.origin, 1));
    expect(result.status).toBe(MonitorCheckStatus.passed);
    expect(result.attempts).toBe(2);
    expect(result.steps.map((step) => step.status)).toEqual([
      MonitorStepStatus.passed,
      MonitorStepStatus.passed,
    ]);
  });

  it('records maxAttempts: 2 for retries: 1', async () => {
    const handle = await startServer([okToken('a'), okToken('b')], [status(500), status(500)]);
    const clock = new FakeClock();
    const { result } = await runCheck(twoStepCheck(handle.origin, 1), clock);
    expect(result.status).toBe(MonitorCheckStatus.failed);
    expect([result.attempts, result.maxAttempts]).toEqual([2, 2]);
    expect(result.durationMs).toBeGreaterThanOrEqual(1000);
  });

  it('starts each attempt with fresh variables', async () => {
    const handle = await startServer([okToken('a'), okToken('b')], [status(500), status(200)]);
    await runCheck(twoStepCheck(handle.origin, 1));
    const tokens = handle
      .listRecordedRequests()
      .filter((request) => request.path === '/first')
      .map((request) => request.headers['x-token']);
    expect(tokens).toEqual(['initial', 'initial']);
  });

  it('waits 1 000 ms on the timer between attempts', async () => {
    const handle = await startServer([okToken('a'), okToken('b')], [status(500), status(200)]);
    const clock = new FakeClock();
    const timer = new FakeTimer(clock);
    const runner = new CheckRunService(
      new StepExecutorService(
        new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock)),
        timer,
        new RefusingScriptSandbox(),
        new SpecPointerService(),
      ),
      timer,
      clock,
      '1.2.3',
    );
    await runner.runCheck(twoStepCheck(handle.origin, 1), contextOf(), signal);
    expect(timer.waits).toEqual([1000]);
  });

  it('fails four 180 s pauses as checkTimeout at the 10-minute deadline', async () => {
    const clock = new FakeClock();
    const check = loadCheck(
      ['name: slow', 'steps:', ...Array.from({ length: 4 }, () => '  - pause: 180s'), ''].join(
        '\n',
      ),
    );
    const { result } = await runCheck(check, clock);
    expect(result.status).toBe(MonitorCheckStatus.failed);
    expect(result.steps.map((step) => step.status)).toEqual([
      ...Array.from({ length: 3 }, () => MonitorStepStatus.passed),
      MonitorStepStatus.failed,
    ]);
    expect(result.steps[3]?.failure?.kind).toBe(MonitorFailureKind.checkTimeout);
    expect(result.durationMs).toBe(600_000);
  });

  it('skips a check whose pre-flight raised an Error, with no attempt', async () => {
    const runner = new CheckRunService(
      new StepExecutorService(
        { send: (): Promise<never> => Promise.reject(new Error('nothing is sent')) },
        new FakeTimer(new FakeClock()),
        new RefusingScriptSandbox(),
        new SpecPointerService(),
      ),
      new FakeTimer(new FakeClock()),
      new FakeClock(),
      '1.2.3',
    );
    const check = loadCheck(['name: skipped', 'steps:', '  - pause: 1s', ''].join('\n'));
    const context = contextOf();
    const diagnostic = {
      code: 'Monitor/EnvironmentVariableMissing',
      severity: DiagnosticSeverity.error,
      message: 'unset',
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    } satisfies ICheckExecution['diagnostics'][number];
    const { result, diagnostics } = await runner.runCheck(
      check,
      { ...context, preflight: { ...context.preflight, diagnostics: [diagnostic] } },
      signal,
    );
    expect([result.status, result.attempts, result.maxAttempts]).toEqual([
      MonitorCheckStatus.skipped,
      0,
      1,
    ]);
    expect(result.steps[0]?.status).toBe(MonitorStepStatus.skipped);
    expect(diagnostics).toEqual([diagnostic]);
  });

  it('copies the check file description, schedule and alerts into its result, and leaves them out when absent', async () => {
    const runner = new CheckRunService(
      new StepExecutorService(
        { send: (): Promise<never> => Promise.reject(new Error('nothing is sent')) },
        new FakeTimer(new FakeClock()),
        new RefusingScriptSandbox(),
        new SpecPointerService(),
      ),
      new FakeTimer(new FakeClock()),
      new FakeClock(),
      '1.2.3',
    );
    const newline = String.fromCharCode(10);
    const bare = loadCheck(['name: facts', 'steps:', '  - pause: 1s', ''].join(newline));
    const described = loadCheck(
      [
        'name: facts',
        'description: Facts API',
        'schedule: { every: 5m }',
        'steps:',
        '  - pause: 1s',
        '',
      ].join(newline),
    );
    const cron = loadCheck(
      ['name: facts', 'schedule: { cron: "*/10 * * * *" }', 'steps:', '  - pause: 1s', ''].join(
        newline,
      ),
    );
    const alerting = { ...bare, file: { ...bare.file, alerts: ['oncall'] } };

    const [bareRun, describedRun, cronRun, alertingRun] = await Promise.all(
      [bare, described, cron, alerting].map((check) => runner.runCheck(check, contextOf(), signal)),
    );

    expect(bareRun?.result).not.toHaveProperty('description');
    expect(bareRun?.result).not.toHaveProperty('schedule');
    expect(bareRun?.result).not.toHaveProperty('alerts');
    expect(describedRun?.result).toMatchObject({ description: 'Facts API', schedule: 'every 5m' });
    expect(cronRun?.result.schedule).toBe('cron */10 * * * *');
    expect(alertingRun?.result.alerts).toEqual(['oncall']);
  });
});
