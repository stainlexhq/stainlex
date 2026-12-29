import { SpecPointerService } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IBundledFile } from '../interfaces/i-bundled-file.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IMonitorHttpRequest } from '../interfaces/i-monitor-http-request.js';
import type { IMonitorRunOnceRequest } from '../interfaces/i-monitor-run-once-request.js';
import type { IMonitorRunnerParts } from '../interfaces/i-monitor-runner-parts.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import { runMonitorOnce } from '../run-monitor-once.function.js';
import { FakeClock, HoldingTimer } from '../test-support/fake-time.spec-support.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { GlobalRandom } from './global.random.js';
import { InMemoryMonitorFileSource } from './in-memory.monitor-file-source.js';
import { NoRunLease } from './no.run-lease.js';
import { createAlertChannel } from '../alert-channel.wiring.js';

/** The `login` check: it reads `{{userId}}` from its caller and extracts `token`. */
const loginCheck = [
  'name: login',
  'steps:',
  '  - request:',
  '      method: POST',
  '      url: "https://api.example.test/login/{{userId}}"',
  '    extract:',
  '      - { from: json, path: $.token, as: token }',
  '',
].join('\n');

/** The `orders` check: it sets `userId`, uses `login`, then sends the token `login` extracted. */
const ordersCheck = [
  'name: orders',
  'schedule: { every: 1h }',
  'variables:',
  '  userId: u1',
  'steps:',
  '  - use: login',
  '  - request:',
  '      method: GET',
  '      url: https://api.example.test/orders',
  '      headers:',
  '        x-token: "{{token}}"',
  '    assert:',
  '      - { source: status, is: equals, value: 200 }',
  '',
].join('\n');

/** Answers every request 200 with a JSON body that holds a token. */
const answer = (): Promise<IMonitorHttpExchange> =>
  Promise.resolve({
    status: 200,
    headers: { 'content-type': 'application/json' },
    body: new TextEncoder().encode('{"token":"t-42"}'),
    timeMs: 1,
    failure: null,
  });

/** Runs the two checks once over memory, recording each request sent. */
function runUseChecks(requests: IMonitorHttpRequest[]): Promise<IMonitorRunReport> {
  return runChecks(
    [
      { path: 'monitors/login.monitor.yml', text: loginCheck },
      { path: 'monitors/orders.monitor.yml', text: ordersCheck },
    ],
    requests,
  );
}

/** Runs the given check files once over memory, every request answered 200 with a token, recording each. */
async function runChecks(
  files: readonly IBundledFile[],
  requests: IMonitorHttpRequest[],
): Promise<IMonitorRunReport> {
  const clock = new FakeClock();
  const request: IMonitorRunOnceRequest = {
    checkDirectory: 'monitors',
    statePath: 'state/monitor-state.json',
    location: 'default',
    history: null,
    dashboard: null,
    includesDashboardExcerpts: true,
    concurrency: 4,
    hostTimeLimitMs: 300_000,
    reportDirectory: null,
    environment: {},
    environmentName: null,
    runnerLabel: 'test',
    label: null,
    buildSource: {
      startDirectory: '.',
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
    },
  };
  const parts: IMonitorRunnerParts = {
    clock,
    monotonicClock: clock,
    httpRequester: {
      send: (sent) => {
        requests.push(sent);
        return answer();
      },
    },
    slackNotifier: { post: () => Promise.reject(new Error('no Slack post here')) },
    alertChannels: (name, config) => createAlertChannel(name, config, parts),
    stateStore: {
      read: () =>
        Promise.resolve({
          state: { schemaVersion: 1, checks: [] },
          problem: null,
          revision: null,
        }),
      write: () => Promise.resolve({ isWritten: true, problem: null, isConflict: false }),
    },
    createRunHistoryStore: (history) => new FileRunHistoryStore(history),
    reportStore: {
      write: () => Promise.resolve(),
      prune: () => Promise.resolve(),
    },
    scriptSandbox: new RefusingScriptSandbox(),
    fileSource: new InMemoryMonitorFileSource(files),
    timer: new HoldingTimer(),
    yamlSourceService: createSourcePositionsModule().yamlSourceService,
    specPointerService: new SpecPointerService(),
    generatorVersion: '1.2.3',
    loadApiModel: { load: () => Promise.resolve(null) },
    validatorSource: new AjvCompilingValidatorSource(),
    runLease: new NoRunLease(),
    random: new GlobalRandom(),
  };
  return runMonitorOnce(request, parts, new AbortController().signal);
}

describe('a use step at run time (F48, 2026-12-12)', () => {
  it('runs the used steps inline: they read the caller variables, and later steps read what they extract', async () => {
    const requests: IMonitorHttpRequest[] = [];

    const report = await runUseChecks(requests);
    const orders = report.checks.find(({ name }) => name === 'orders');

    expect(orders?.status).toBe(MonitorCheckStatus.passed);
    expect(orders?.steps.map(({ index, label }) => [index, label])).toEqual([
      [1, 'login / POST https://api.example.test/login/{{userId}}'],
      [2, 'GET https://api.example.test/orders'],
    ]);
    const sentByOrders = requests.filter(
      ({ headers }) => headers['x-stainlex-monitor-check'] === 'orders',
    );
    expect(sentByOrders.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'POST https://api.example.test/login/u1',
      'GET https://api.example.test/orders',
    ]);
    expect(sentByOrders[1]?.headers['x-token']).toBe('t-42');
  });

  /** One hourly check file, from its body lines. */
  const fileOf = (name: string, lines: readonly string[]): IBundledFile => ({
    path: `monitors/${name}.monitor.yml`,
    text: [`name: ${name}`, 'schedule: { every: 1h }', ...lines, ''].join('\n'),
  });
  const tokenStep = [
    '  - request: { method: POST, url: "https://api.example.test/token" }',
    '    extract: [{ from: json, path: $.token, as: token }]',
  ];

  it('fails the last used step as unresolvedVariable when a use variable has no value (M2)', async () => {
    const report = await runChecks(
      [
        fileOf('login', ['steps:', ...tokenStep]),
        fileOf('caller', ['steps:', '  - use: login', '    variables: { owner: "{{nobody}}" }']),
      ],
      [],
    );
    const caller = report.checks.find(({ name }) => name === 'caller');

    expect(caller?.status).toBe(MonitorCheckStatus.failed);
    expect(caller?.steps[0]?.failure?.kind).toBe(MonitorFailureKind.unresolvedVariable);
    expect(caller?.steps[0]?.failure?.reason).toContain('nobody');
  });

  it('sets nested use variables innermost first (M2)', async () => {
    const requests: IMonitorHttpRequest[] = [];
    const report = await runChecks(
      [
        fileOf('login', ['steps:', ...tokenStep]),
        fileOf('session', ['steps:', '  - use: login', '    variables: { inner: "{{token}}" }']),
        fileOf('caller', [
          'steps:',
          '  - use: session',
          '    variables: { outer: "{{inner}}-x" }',
          '  - request:',
          '      method: GET',
          '      url: https://api.example.test/orders',
          '      headers: { x-outer: "{{outer}}" }',
        ]),
      ],
      requests,
    );

    expect(report.checks.find(({ name }) => name === 'caller')?.status).toBe(
      MonitorCheckStatus.passed,
    );
    const orders = requests.find(
      ({ url, headers }) =>
        url.endsWith('/orders') && headers['x-stainlex-monitor-check'] === 'caller',
    );
    expect(orders?.headers['x-outer']).toBe('t-42-x');
  });

  it('leaves the variables unset and the rest notRun when a used step fails (M2)', async () => {
    const report = await runChecks(
      [
        fileOf('login', [
          'steps:',
          '  - request: { method: POST, url: "https://api.example.test/token" }',
          '    assert: [{ source: status, is: equals, value: 500 }]',
        ]),
        fileOf('caller', [
          'steps:',
          '  - use: login',
          '    variables: { owner: "{{token}}" }',
          '  - request: { method: GET, url: "https://api.example.test/{{owner}}" }',
        ]),
      ],
      [],
    );
    const caller = report.checks.find(({ name }) => name === 'caller');

    expect(caller?.steps.map(({ status }) => status)).toEqual([
      MonitorStepStatus.failed,
      MonitorStepStatus.notRun,
    ]);
    expect(caller?.steps[0]?.failure).toBeNull();
  });

  it('fails a basicAuth step with an unresolved variable before sending it (M2)', async () => {
    const requests: IMonitorHttpRequest[] = [];
    const report = await runChecks(
      [
        fileOf('caller', [
          'steps:',
          '  - request:',
          '      method: GET',
          '      url: https://api.example.test/me',
          '      basicAuth: { username: "{{who}}", password: "{{env.PW}}" }',
        ]),
      ],
      requests,
    );
    const caller = report.checks.find(({ name }) => name === 'caller');

    expect(requests).toEqual([]);
    expect(caller?.status).not.toBe(MonitorCheckStatus.passed);
  });
});
