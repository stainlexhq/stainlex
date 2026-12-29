import { SpecPointerService } from '@stainlex/openapi';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import { createAlertChannel } from '../alert-channel.wiring.js';
import { AssertionSource } from '../enums/assertion-source.enum.js';
import { ComparisonOperator } from '../enums/comparison-operator.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IBundledFile } from '../interfaces/i-bundled-file.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorConditionConfig } from '../interfaces/i-monitor-condition-config.js';
import type { IMonitorHttpExchange } from '../interfaces/i-monitor-http-exchange.js';
import type { IMonitorHttpRequest } from '../interfaces/i-monitor-http-request.js';
import type { IMonitorRunOnceRequest } from '../interfaces/i-monitor-run-once-request.js';
import type { IMonitorRunnerParts } from '../interfaces/i-monitor-runner-parts.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IStepContext } from '../interfaces/i-step-context.js';
import { runMonitorOnce } from '../run-monitor-once.function.js';
import { monitorRunReportSchema } from '../schemas/monitor-run-report.schema.js';
import { FakeClock } from '../test-support/fake-time.spec-support.js';
import { RefusingScriptSandbox } from '../test-support/refusing-script-sandbox.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { AssertionEvaluatorService } from './assertion-evaluator.service.js';
import { ConditionEvaluatorService } from './condition-evaluator.service.js';
import { FileRunHistoryStore } from './file.run-history-store.js';
import { GlobalRandom } from './global.random.js';
import { GlobalTimer } from './global.timer.js';
import { HtmlRunReportService } from './html-run-report.service.js';
import { InMemoryMonitorFileSource } from './in-memory.monitor-file-source.js';
import { MonitorExplainService } from './monitor-explain.service.js';
import { NoRunLease } from './no.run-lease.js';
import { SlackFailureDetailService } from './slack-failure-detail.service.js';

/** Answers one request; `attempt` is the value of its attempt header. */
type Responder = (request: IMonitorHttpRequest, attempt: number) => IMonitorHttpExchange;

/** A response with a status and a JSON body. */
const fakeStripeKey = ['sk', 'live', '9f86d081884c7d659a2feaa0c55ad016'].join('_');

const respond = (status: number, body = '{}'): IMonitorHttpExchange => ({
  status,
  headers: { 'content-type': 'application/json' },
  body: new TextEncoder().encode(body),
  timeMs: 1,
  failure: null,
});

/** One hourly check file, from its body lines. */
const fileOf = (name: string, lines: readonly string[]): IBundledFile => ({
  path: `monitors/${name}.monitor.yml`,
  text: [`name: ${name}`, 'schedule: { every: 1h }', ...lines, ''].join('\n'),
});

/** A step that reads `state` from `/status`. */
const statusStep = [
  '  - request: { method: GET, url: "https://api.example.test/status" }',
  '    extract: [{ from: json, path: $.state, as: state }]',
];

/** Runs the given check files once over memory, answering each request by `responder` and recording it. */
async function runChecks(
  files: readonly IBundledFile[],
  responder: Responder,
  requests: IMonitorHttpRequest[] = [],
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
        return Promise.resolve(
          responder(sent, Number(sent.headers['x-stainlex-monitor-attempt'] ?? '1')),
        );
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
    reportStore: { write: () => Promise.resolve(), prune: () => Promise.resolve() },
    scriptSandbox: new RefusingScriptSandbox(),
    fileSource: new InMemoryMonitorFileSource(files),
    timer: new GlobalTimer(),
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

/** The check named `name` in a report. */
function requireCheck(report: IMonitorRunReport, name: string): IMonitorCheckResult {
  const check = report.checks.find((candidate) => candidate.name === name);
  if (check === undefined) {
    throw new Error(`no check ${name} in the report`);
  }
  return check;
}

/** The check with a true block (`ready`), a false block (`gone`), then a last request. */
const twoBlocks = fileOf('orders', [
  'retries: 1',
  'steps:',
  ...statusStep,
  '  - name: when ready',
  '    if: { left: "{{state}}", is: equals, right: ready }',
  '    steps:',
  '      - request: { method: POST, url: "https://api.example.test/capture" }',
  '  - if: { left: "{{state}}", is: equals, right: gone }',
  '    steps:',
  '      - request: { method: POST, url: "https://api.example.test/refund" }',
  '      - pause: 1s',
  '  - request: { method: GET, url: "https://api.example.test/end" }',
  '    assert: [{ source: status, is: equals, value: 200 }]',
]);

describe('a condition block (F48, M17 task 1241)', () => {
  it('m17-condition-acceptance-1: runs a true block, skips a false one, and the report validates', async () => {
    const requests: IMonitorHttpRequest[] = [];
    const report = await runChecks(
      [twoBlocks],
      ({ url }) => respond(200, url.endsWith('/status') ? '{"state":"ready"}' : '{}'),
      requests,
    );
    const check = requireCheck(report, 'orders');

    expect(check.status).toBe(MonitorCheckStatus.passed);
    expect(check.steps.map(({ index, label, status }) => [index, label, status])).toEqual([
      [1, 'GET https://api.example.test/status', MonitorStepStatus.passed],
      [2, 'when ready', MonitorStepStatus.passed],
      [3, 'POST https://api.example.test/capture', MonitorStepStatus.passed],
      [4, 'if {{state}} equals "gone"', MonitorStepStatus.passed],
      [5, 'POST https://api.example.test/refund', MonitorStepStatus.skipped],
      [6, 'pause 1s', MonitorStepStatus.skipped],
      [7, 'GET https://api.example.test/end', MonitorStepStatus.passed],
    ]);
    expect(check.steps[1]?.condition).toEqual({
      left: 'ready',
      right: 'ready',
      is: ComparisonOperator.equals,
      isMet: true,
    });
    expect(check.steps[3]?.condition?.isMet).toBe(false);
    expect(check.steps[0]?.condition).toBeUndefined();
    expect(requests.map(({ url }) => url.replace('https://api.example.test', ''))).toEqual([
      '/status',
      '/capture',
      '/end',
    ]);
    const validate = new Ajv({ allErrors: true, allowUnionTypes: true }).compile(
      monitorRunReportSchema,
    );
    expect(validate(report), JSON.stringify(validate.errors)).toBe(true);
  });

  it('re-evaluates the condition on a retry', async () => {
    const requests: IMonitorHttpRequest[] = [];
    const report = await runChecks(
      [twoBlocks],
      ({ url }, attempt) => {
        if (url.endsWith('/status')) {
          return respond(200, attempt === 1 ? '{"state":"gone"}' : '{"state":"ready"}');
        }
        return respond(url.endsWith('/end') && attempt === 1 ? 500 : 200);
      },
      requests,
    );
    const check = requireCheck(report, 'orders');

    expect(check.status).toBe(MonitorCheckStatus.passed);
    expect(check.attempts).toBe(2);
    expect(check.steps.map(({ condition }) => condition?.isMet)).toEqual([
      undefined,
      true,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
    ]);
    expect(requests.map(({ url }) => url.replace('https://api.example.test', ''))).toEqual([
      '/status',
      '/refund',
      '/end',
      '/status',
      '/capture',
      '/end',
    ]);
  });

  it('reports skipped inner steps as not failed', async () => {
    const report = await runChecks([twoBlocks], ({ url }) =>
      respond(url.endsWith('/end') ? 500 : 200, '{"state":"pending"}'),
    );
    const check = requireCheck(report, 'orders');

    expect(check.status).toBe(MonitorCheckStatus.failed);
    expect(check.steps.filter(({ status }) => status === MonitorStepStatus.failed)).toHaveLength(1);
    expect(check.steps.map(({ status }) => status).slice(1, 6)).toEqual([
      MonitorStepStatus.passed,
      MonitorStepStatus.skipped,
      MonitorStepStatus.passed,
      MonitorStepStatus.skipped,
      MonitorStepStatus.skipped,
    ]);
    const slack = new SlackFailureDetailService().render(check, { secrets: [] });
    expect(slack).toContain('failed at step 7 of 7');
    expect(slack).toContain('• condition false: step 3 skipped');
    expect(slack).toContain('• condition false: steps 5–6 skipped');
    const [explanation] = new MonitorExplainService().explain(report).checks;
    expect(explanation?.evidence).toEqual(
      expect.arrayContaining([
        'condition false: step 3 skipped',
        'condition false: steps 5–6 skipped',
      ]),
    );
  });

  it('fails the check at the block when a template has no value', async () => {
    const report = await runChecks(
      [
        fileOf('orders', [
          'steps:',
          '  - if: { left: "{{nobody}}", is: notEmpty }',
          '    steps:',
          '      - request: { method: GET, url: "https://api.example.test/a" }',
          '  - request: { method: GET, url: "https://api.example.test/b" }',
        ]),
      ],
      () => respond(200),
    );
    const check = requireCheck(report, 'orders');

    expect(check.status).toBe(MonitorCheckStatus.failed);
    expect(check.steps.map(({ status }) => status)).toEqual([
      MonitorStepStatus.failed,
      MonitorStepStatus.notRun,
      MonitorStepStatus.notRun,
    ]);
    expect(check.steps[0]?.failure).toEqual({
      kind: MonitorFailureKind.unresolvedVariable,
      reason: 'no value for nobody in the condition',
    });
    expect(check.steps[0]?.condition).toBeNull();
    expect(report.diagnostics.map(({ code }) => code)).toContain('Monitor/ConditionUnresolved');
  });

  it('refuses an if inside an if, written or through a use', async () => {
    const inner = [
      '      - if: { left: "a", is: equals, right: a }',
      '        steps: [{ pause: 1s }]',
    ];
    const report = await runChecks(
      [
        fileOf('written', ['steps:', '  - if: { left: "a", is: empty }', '    steps:', ...inner]),
        fileOf('guarded', [
          'steps:',
          '  - if: { left: "a", is: empty }',
          '    steps: [{ pause: 1s }]',
        ]),
        fileOf('caller', [
          'steps:',
          '  - if: { left: "a", is: empty }',
          '    steps: [{ use: guarded }]',
        ]),
        fileOf('middle', ['steps: [{ use: guarded }]']),
        fileOf('deep', [
          'steps:',
          '  - if: { left: "a", is: empty }',
          '    steps: [{ use: middle }]',
        ]),
      ],
      () => respond(200),
    );

    expect(report.checks.map(({ name }) => name)).toEqual(['guarded', 'middle']);
    const invalid = report.diagnostics.filter(({ code }) => code === 'Monitor/CheckFileInvalid');
    expect([...new Set(invalid.map(({ location }) => location.config?.file))]).toEqual([
      'monitors/written.monitor.yml',
      'monitors/caller.monitor.yml',
      'monitors/deep.monitor.yml',
    ]);
    expect(invalid.at(-2)?.message).toContain('an if cannot hold another if');
    expect(invalid.at(-1)?.message).toContain(
      '"guarded" holds an if block and is used inside one (deep -> middle -> guarded)',
    );
  });

  it("scans a block's condition and steps for literal secrets", async () => {
    const report = await runChecks(
      [
        fileOf('probe', [
          'steps:',
          `  - if: { left: "{{who}}", is: equals, right: ${fakeStripeKey} }`,
          '    steps:',
          '      - request:',
          '          method: GET',
          '          url: https://api.example.test/a',
          '          headers: { x-functions-key: 9f86d081884c7d659a2feaa0c55ad015 }',
        ]),
      ],
      () => respond(200),
    );

    const warned = report.diagnostics
      .filter(({ code }) => code === 'Monitor/LiteralSecret')
      .map(({ location }) => location.config?.keyPath);
    expect(warned.sort()).toEqual(
      ['steps[0].if.right', 'steps[0].steps[0].request.headers.x-functions-key'].sort(),
    );
  });

  it('skips a use inside a block that did not hold, never failing on its variables', async () => {
    const requests: IMonitorHttpRequest[] = [];
    const report = await runChecks(
      [
        fileOf('login', [
          'steps:',
          '  - request: { method: POST, url: "https://api.example.test/token" }',
          '    extract: [{ from: json, path: $.token, as: token }]',
        ]),
        fileOf('caller', [
          'steps:',
          '  - if: { left: "a", is: equals, right: b }',
          '    steps:',
          '      - use: login',
          '        variables: { owner: "{{token}}" }',
          '  - request: { method: GET, url: "https://api.example.test/orders" }',
        ]),
      ],
      () => respond(200, '{"token":"t-42"}'),
      requests,
    );
    const caller = requireCheck(report, 'caller');

    expect(caller.status).toBe(MonitorCheckStatus.passed);
    expect(caller.steps.map(({ status, failure }) => [status, failure])).toEqual([
      [MonitorStepStatus.passed, null],
      [MonitorStepStatus.skipped, null],
      [MonitorStepStatus.passed, null],
    ]);
    expect(
      requests
        .filter(({ headers }) => headers['x-stainlex-monitor-check'] === 'caller')
        .map(({ url }) => url),
    ).toEqual(['https://api.example.test/orders']);
  });

  it("sets a use step's variables when the used check ends in a block that did not hold", async () => {
    const requests: IMonitorHttpRequest[] = [];
    const report = await runChecks(
      [
        fileOf('login', [
          'steps:',
          '  - request: { method: POST, url: "https://api.example.test/token" }',
          '    extract: [{ from: json, path: $.token, as: token }]',
          '  - if: { left: "{{token}}", is: equals, right: never }',
          '    steps: [{ request: { method: POST, url: "https://api.example.test/refresh" } }]',
        ]),
        fileOf('caller', [
          'steps:',
          '  - use: login',
          '    variables: { owner: "{{token}}" }',
          '  - request: { method: GET, url: "https://api.example.test/orders/{{owner}}" }',
        ]),
      ],
      () => respond(200, '{"token":"t-42"}'),
      requests,
    );
    const caller = requireCheck(report, 'caller');

    expect(caller.status).toBe(MonitorCheckStatus.passed);
    expect(caller.steps.map(({ status }) => status)).toEqual([
      MonitorStepStatus.passed,
      MonitorStepStatus.passed,
      MonitorStepStatus.skipped,
      MonitorStepStatus.passed,
    ]);
    expect(
      requests
        .filter(({ headers }) => headers['x-stainlex-monitor-check'] === 'caller')
        .map(({ url }) => url),
    ).toContain('https://api.example.test/orders/t-42');
  });

  it("counts a block's steps against the check's 100-step limit", async () => {
    const pauses = Array.from({ length: 100 }, () => '      - pause: 1s');
    const block = ['  - if: { left: "a", is: empty }', '    steps:', ...pauses];
    const report = await runChecks(
      [fileOf('long', ['steps:', ...block]), fileOf('full', ['steps:', ...block.slice(0, -1)])],
      () => respond(200),
    );

    expect(report.checks.map(({ name }) => name)).toEqual(['full']);
    expect(report.diagnostics.map(({ message }) => message)).toEqual([
      'monitors/long.monitor.yml: the check has 101 steps counting the steps inside its if blocks; a check holds at most 100.',
    ]);
  });
});

/** The lines of an importer marker step, indented as a step of `steps:` (`  `) or of a block (`      `). */
const markerStep = (indent: string, stepType: string): string[] => [
  `${indent}- note: imported ${stepType} step`,
  `${indent}  unconverted:`,
  `${indent}    from: runscope`,
  `${indent}    stepType: ${stepType}`,
  `${indent}    sourcePath: /steps/1/step_type`,
  `${indent}    reason: A ${stepType} step has no equivalent in phase 1.`,
  `${indent}    action: Rebuild the step by hand.`,
];

/** A check with a request, a marker step, a condition block holding a marker, and a last request. */
const markedCheck = fileOf('imported', [
  'steps:',
  ...statusStep,
  ...markerStep('  ', 'ghost-inspector'),
  '  - if: { left: "{{state}}", is: equals, right: ready }',
  '    steps:',
  '      - request: { method: POST, url: "https://api.example.test/capture" }',
  ...markerStep('      ', 'mcp'),
  '  - request: { method: GET, url: "https://api.example.test/end" }',
  'unconverted:',
  '  - from: runscope',
  '    field: environments.verify_ssl',
  '    sourcePath: /environments/0/verify_ssl',
  '    reason: verify_ssl is false and stainlex has no option to skip TLS verification.',
  '    action: Give the host a valid certificate.',
]);

describe('an importer marker (F48, M17 task 1243)', () => {
  it('never runs an unconverted step', async () => {
    const requests: IMonitorHttpRequest[] = [];
    const report = await runChecks(
      [markedCheck],
      ({ url }) => respond(200, url.endsWith('/status') ? '{"state":"ready"}' : '{}'),
      requests,
    );
    const check = requireCheck(report, 'imported');

    expect(check.steps.map(({ index, label, status }) => [index, label, status])).toEqual([
      [1, 'GET https://api.example.test/status', MonitorStepStatus.passed],
      [2, 'unconverted ghost-inspector', MonitorStepStatus.skipped],
      [3, 'if {{state}} equals "ready"', MonitorStepStatus.passed],
      [4, 'POST https://api.example.test/capture', MonitorStepStatus.passed],
      [5, 'unconverted mcp', MonitorStepStatus.skipped],
      [6, 'GET https://api.example.test/end', MonitorStepStatus.passed],
    ]);
    expect(requests.map(({ url }) => url.replace('https://api.example.test', ''))).toEqual([
      '/status',
      '/capture',
      '/end',
    ]);
    const warnings = report.diagnostics.filter(({ code }) => code === 'Monitor/StepUnconverted');
    expect(warnings.map(({ severity, message }) => [severity, message])).toEqual([
      [
        'warning',
        'The check "imported" has 2 unconverted step(s), skipped: step 2 (/steps/1/step_type): A ghost-inspector step has no equivalent in phase 1; step 5 (/steps/1/step_type): A mcp step has no equivalent in phase 1. Rebuild each by hand, then delete its unconverted step.',
      ],
    ]);
    const notes = report.diagnostics.filter(({ code }) => code === 'Monitor/CheckUnconverted');
    expect(notes.map(({ severity, location }) => [severity, location.config?.line])).toEqual([
      ['note', 24],
    ]);
  });

  it('keeps the check passing when only a marker is skipped', async () => {
    const report = await runChecks([markedCheck], ({ url }) =>
      respond(200, url.endsWith('/status') ? '{"state":"ready"}' : '{}'),
    );

    expect(requireCheck(report, 'imported').status).toBe(MonitorCheckStatus.passed);
  });

  it('raises the marker Warning once per run, not once per attempt', async () => {
    const report = await runChecks(
      [fileOf('retried', ['retries: 2', 'steps:', ...statusStep, ...markerStep('  ', 'ghost')])],
      () => respond(500),
    );
    const check = requireCheck(report, 'retried');

    expect(check.attempts).toBe(3);
    expect(check.status).toBe(MonitorCheckStatus.failed);
    expect(
      report.diagnostics.filter(({ code }) => code === 'Monitor/StepUnconverted'),
    ).toHaveLength(1);
  });

  it('never reads a top-level marker after a false block as skipped by the block', async () => {
    const report = await runChecks(
      [
        fileOf('after-block', [
          'steps:',
          ...statusStep,
          '  - if: { left: "{{state}}", is: equals, right: gone }',
          '    steps:',
          '      - request: { method: POST, url: "https://api.example.test/refund" }',
          ...markerStep('      ', 'mcp'),
          ...markerStep('  ', 'ghost'),
          '  - request: { method: GET, url: "https://api.example.test/end" }',
          '    assert: [{ source: status, is: equals, value: 200 }]',
        ]),
      ],
      ({ url }) => respond(url.endsWith('/end') ? 500 : 200, '{"state":"ready"}'),
    );
    const check = requireCheck(report, 'after-block');

    expect(check.steps.map(({ status, isUnconverted }) => [status, isUnconverted])).toEqual([
      [MonitorStepStatus.passed, undefined],
      [MonitorStepStatus.passed, undefined],
      [MonitorStepStatus.skipped, undefined],
      [MonitorStepStatus.skipped, undefined],
      [MonitorStepStatus.skipped, true],
      [MonitorStepStatus.failed, undefined],
    ]);
    const line = 'condition false: steps 3–4 skipped';
    const slack = new SlackFailureDetailService().render(check, { secrets: [] });
    expect(slack).toContain(`• ${line}`);
    expect(slack).not.toContain('steps 3–5');
    const [explanation] = new MonitorExplainService().explain(report).checks;
    expect(explanation?.evidence).toContain(line);
    const html = [
      ...new HtmlRunReportService().render(report, [], {
        viewRunUrl: null,
        editCheckBaseUrl: null,
        editCheckPaths: new Map(),
        reportPath: null,
        runnerLabel: 'test',
        environmentName: null,
        redactionSet: { secrets: [] },
      }),
    ].join('');
    expect(html).toContain(`<p class="retry">${line}</p>`);
    expect(html).not.toContain('steps 3–5');
    const validate = new Ajv({ allErrors: true, allowUnionTypes: true }).compile(
      monitorRunReportSchema,
    );
    expect(validate(report), JSON.stringify(validate.errors)).toBe(true);
  });

  it('reports a check whose every step is a marker as skipped: it ran nothing', async () => {
    const requests: IMonitorHttpRequest[] = [];
    const report = await runChecks(
      [
        fileOf('only-markers', [
          'steps:',
          ...markerStep('  ', 'ghost'),
          ...markerStep('  ', 'mcp'),
        ]),
      ],
      () => respond(200),
      requests,
    );
    const check = requireCheck(report, 'only-markers');

    expect(check.status).toBe(MonitorCheckStatus.skipped);
    expect(check.attempts).toBe(0);
    expect(check.steps.map(({ status }) => status)).toEqual([
      MonitorStepStatus.skipped,
      MonitorStepStatus.skipped,
    ]);
    expect(requests).toEqual([]);
    expect(
      report.diagnostics.filter(({ code }) => code === 'Monitor/StepUnconverted'),
    ).toHaveLength(1);
  });

  it('refuses a marker step that also sends a request', async () => {
    const report = await runChecks(
      [
        fileOf('mixed', [
          'steps:',
          ...markerStep('  ', 'ghost'),
          '    request: { method: GET, url: "https://api.example.test/x" }',
        ]),
      ],
      () => respond(200),
    );

    expect(report.checks).toEqual([]);
    expect(report.diagnostics.map(({ code }) => code)).toContain('Monitor/CheckFileInvalid');
  });
});

/** The values a condition's left side and an assertion's actual body take in the operator table. */
const actuals: readonly string[] = ['', 'ready', 'rea', '5', '12.5', '-3', 'null', '{"a":1}'];

/** The values a condition's `right` and an assertion's `value` take in the operator table. */
const rights: ReadonlyArray<IMonitorConditionConfig['right']> = [
  'ready',
  'rea',
  '5',
  5,
  10,
  true,
  null,
  'a',
];

/** The operators that take no `right`. */
const valueless: readonly ComparisonOperator[] = [
  ComparisonOperator.empty,
  ComparisonOperator.notEmpty,
  ComparisonOperator.isNull,
  ComparisonOperator.isNumber,
];

/** One validator source for every case of the operator table; no case validates a schema. */
const validatorSource = new AjvCompilingValidatorSource();

/** A step context whose only variable is `actual`. */
function contextOf(actual: string): IStepContext {
  return {
    scope: {
      builtIns: {},
      environmentVariables: {},
      checkVariables: { actual },
      extracted: {},
      environment: {},
    },
    baseUrl: null,
    environmentHeaders: {},
    defaultHeaders: {},
    defaultTimeoutMs: 1000,
    redactionSet: { secrets: [] },
    allowedHosts: [],
    apiModel: null,
    validatorSource,
    schemaCache: new Map(),
  };
}

describe('ConditionEvaluatorService (M17 task 1241)', () => {
  const conditions = new ConditionEvaluatorService();
  const assertions = new AssertionEvaluatorService();
  const block = { config: {}, index: 1, label: 'block', timeoutMs: 1000 };

  it.each(Object.values(ComparisonOperator))(
    'evaluates each operator as the assertion does: %s',
    (operator) => {
      const cases = valueless.includes(operator) ? [undefined] : rights;
      for (const actual of actuals) {
        for (const right of cases) {
          const context = contextOf(actual);
          const condition: IMonitorConditionConfig =
            right === undefined
              ? { left: '{{actual}}', is: operator }
              : { left: '{{actual}}', is: operator, right };
          const asserted = assertions.evaluate(
            { source: AssertionSource.text, is: operator, value: right },
            respond(200, actual),
            context.scope,
            context.redactionSet,
          );
          const decided = conditions.evaluate(block, condition, context);

          expect(decided.result.condition?.isMet, `${actual} ${operator} ${String(right)}`).toBe(
            asserted.status === MonitorStepStatus.passed,
          );
        }
      }
    },
  );
});
