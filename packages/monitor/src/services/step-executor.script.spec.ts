import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Ajv } from 'ajv';
import {
  createConformanceModule,
  ScriptedAction,
  type IScriptedServerHandle,
} from '@stainlex/conformance';
import { DomainException } from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IToolchain } from '@stainlex/writer-kit';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { SpecPointerService } from '@stainlex/openapi';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorFailureKind } from '../enums/monitor-failure-kind.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { IStepContext } from '../interfaces/i-step-context.js';
import type { IStepExecution } from '../interfaces/i-step-execution.js';
import { FakeClock, FakeTimer } from '../test-support/fake-time.spec-support.js';
import { monitorRunReportSchema } from '../schemas/monitor-run-report.schema.js';
import { LoopbackOnlyHttpRequester } from '../test-support/loopback-only.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { DenoScriptSandbox } from './deno.script-sandbox.js';
import { IsolatedProcessRunner } from './isolated-process-runner.spec-support.js';
import { NodeHttpRequester } from './node.http-requester.js';
import { RunReportService } from './run-report.service.js';
import { StepExecutorService } from './step-executor.service.js';

/** The checkout, where `pnpm seed:deno` (task 911) puts Deno and its cache. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** The seeded Deno binary. */
const seededDeno = join(
  repositoryRoot,
  '.cache',
  'deno',
  process.platform === 'win32' ? 'deno.exe' : 'deno',
);

/** The seeded `DENO_DIR`, holding the script libraries. */
const seededDenoDirectory = join(repositoryRoot, '.cache', 'deno-dir');

/** A secret the environment holds and the redaction set names. */
const secretValue = 'sk-live-script-secret';

/** What the toolchain's missing-Deno exception says; core's names `stainlex monitor setup` the same way. */
const missingDenoMessage = 'deno was not found. Run `stainlex monitor setup`, or install Deno.';

/** Core's `ToolchainNotFoundException` stand-in: the monitor package cannot import core. */
class MissingDenoException extends DomainException {
  readonly code = 'toolchainNotFound';

  readonly exitCode = 1;

  constructor() {
    super(missingDenoMessage);
  }
}

const { scriptedServer } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);
const stops: Array<() => Promise<void>> = [];
const signal = new AbortController().signal;

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

/** Starts a scripted server answering `GET <path>` with 200 and a JSON body. */
async function startServer(path: string): Promise<IScriptedServerHandle> {
  const handle = await scriptedServer.start([
    {
      method: 'GET',
      path,
      responses: [{ action: ScriptedAction.respond, status: 200, body: { id: 7 } }],
    },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** A step context whose environment holds the secret, exposed as `apiKey` by the environment's variables and as `ownKey` by the check's. */
function contextOf(secret: string): IStepContext {
  return {
    scope: {
      builtIns: {},
      environmentVariables: { apiKey: '{{env.API_KEY}}' },
      checkVariables: { ownKey: '{{env.API_KEY}}' },
      extracted: {},
      environment: { API_KEY: secret },
    },
    baseUrl: null,
    environmentHeaders: {},
    defaultHeaders: {},
    defaultTimeoutMs: 20_000,
    redactionSet: { secrets: [{ name: 'API_KEY', value: secret }] },
    allowedHosts: [],
    apiModel: null,
    validatorSource: new AjvCompilingValidatorSource(),
    schemaCache: new Map(),
  };
}

/** Runs one step through an executor whose sandbox is the seeded Deno, or a toolchain that finds none. */
function run(
  config: IMonitorStepConfig,
  toolchain?: IToolchain,
  secret = secretValue,
): Promise<IStepExecution> {
  const clock = new FakeClock();
  const executor = new StepExecutorService(
    new LoopbackOnlyHttpRequester(new NodeHttpRequester(clock)),
    new FakeTimer(clock),
    new DenoScriptSandbox(
      new IsolatedProcessRunner(),
      toolchain ?? { resolve: (): string => seededDeno },
      seededDenoDirectory,
    ),
    new SpecPointerService(),
  );
  return executor.execute(
    { config, index: 1, label: 'step', timeoutMs: 20_000 },
    contextOf(secret),
    signal,
  );
}

describe('StepExecutorService scripts (F48, task 959)', () => {
  beforeAll(() => {
    if (!existsSync(seededDeno) || !existsSync(seededDenoDirectory)) {
      throw new Error(`Deno is not seeded at ${seededDeno}; run \`pnpm seed:deno\`.`);
    }
  });

  it('rebuilds the request after a before script sets a variable', async () => {
    const handle = await startServer('/items/7');
    const execution = await run({
      request: { method: 'GET', url: `${handle.origin}/items/{{itemId}}` },
      scripts: {
        before: "log(request.url); variables.set('itemId', String(6 + 1));",
      },
    });
    expect(execution.result.status).toBe(MonitorStepStatus.passed);
    expect(execution.result.request?.url).toBe(`${handle.origin}/items/7`);
    expect(execution.result.logLines).toEqual([`${handle.origin}/items/{{itemId}}`]);
    expect(execution.extracted).toEqual({ itemId: '7' });
  });

  it('fails the step on a failed script assertion', async () => {
    const handle = await startServer('/items');
    const execution = await run({
      request: { method: 'GET', url: `${handle.origin}/items` },
      scripts: { after: 'assert.equal(response.status, 201);' },
    });
    expect(execution.result.status).toBe(MonitorStepStatus.failed);
    expect(execution.result.failure).toBeNull();
    expect(execution.result.assertions).toHaveLength(1);
    expect(execution.result.assertions[0]?.status).toBe(MonitorStepStatus.failed);
  });

  it('redacts a secret a script logs', async () => {
    const handle = await startServer('/items');
    const execution = await run({
      request: { method: 'GET', url: `${handle.origin}/items` },
      scripts: {
        after: [
          "log('key=' + variables.get('apiKey'));",
          "assert.equal(variables.get('apiKey'), 'nope');",
          "throw new Error('stopped with ' + variables.get('apiKey'));",
        ].join('\n'),
      },
    });
    expect(execution.result.logLines).toEqual(['key={{env.API_KEY}}']);
    expect(execution.result.failure?.kind).toBe(MonitorFailureKind.script);
    expect(execution.result.failure?.reason).toContain('{{env.API_KEY}}');
    expect(JSON.stringify(execution.result)).not.toContain(secretValue);
  });

  it('resolves {{env.NAME}} in script source before running', async () => {
    const handle = await startServer('/items');
    const execution = await run({
      request: { method: 'GET', url: `${handle.origin}/items` },
      scripts: {
        before: "variables.set('token', '{{env.API_KEY}}'); variables.set('kept', '{{itemId}}');",
      },
    });
    expect(execution.result.status).toBe(MonitorStepStatus.passed);
    expect(execution.extracted).toEqual({ token: secretValue, kept: '{{itemId}}' });
  });

  it.each([
    ['a backslash', 'pass\\word'],
    ['a single quote', "it's-secret"],
    ['a double quote', 'say "secret"'],
    ['a backtick', 'back`tick-secret'],
    ['a template placeholder', ['$', '{log("pwned")}'].join('')],
    ['a newline', 'line-one\nline-two'],
    ['a quote that would end the literal', "x'); log('pwned'); ('"],
    ['a line separator', 'u\u2028v-secret'],
  ])(
    'passes a secret with %s to the script exactly, runs none of it and redacts its log',
    async (_label, secret) => {
      const handle = await startServer('/items');
      const execution = await run(
        {
          request: { method: 'GET', url: `${handle.origin}/items` },
          scripts: {
            after: [
              "const original = variables.get('apiKey');",
              "const own = variables.get('ownKey');",
              'const literals = [own, \'{{env.API_KEY}}\', "{{env.API_KEY}}", `{{env.API_KEY}}`];',
              "log(literals.every((literal) => literal === original) ? 'same' : 'differs');",
              "log('{{env.API_KEY}}');",
            ].join('\n'),
          },
        },
        undefined,
        secret,
      );
      expect(execution.result.failure).toBeNull();
      expect(execution.result.logLines).toEqual(['same', '{{env.API_KEY}}']);
      expect(JSON.stringify(execution.result)).not.toContain('pwned');
      expect(JSON.stringify(execution.result)).not.toContain(JSON.stringify(secret).slice(1, -1));
    },
  );

  it('fails the step as a script, naming stainlex monitor setup, when Deno is missing', async () => {
    const handle = await startServer('/items');
    const execution = await run(
      {
        request: { method: 'GET', url: `${handle.origin}/items` },
        scripts: { after: "log('never');" },
      },
      {
        resolve: (): never => {
          throw new MissingDenoException();
        },
      },
    );
    expect(execution.result.status).toBe(MonitorStepStatus.failed);
    expect(execution.result.failure).toEqual({
      kind: MonitorFailureKind.script,
      reason: missingDenoMessage,
    });
  });

  it('counts 2 scripts run and 1 passed when the after script fails, in a report that validates', async () => {
    const handle = await startServer('/items');
    const execution = await run({
      request: { method: 'GET', url: `${handle.origin}/items` },
      scripts: { before: 'assert.equal(1, 1);', after: 'assert.equal(response.status, 500);' },
    });
    expect(execution.result).toMatchObject({
      status: MonitorStepStatus.failed,
      scriptsRun: 2,
      scriptsPassed: 1,
    });
    const report = new RunReportService().buildReport({
      label: 'scripts',
      startedAt: new Date('2026-12-11T10:00:00.000Z'),
      finishedAt: new Date('2026-12-11T10:00:01.000Z'),
      results: [
        {
          name: 'scripted',
          file: 'monitors/scripted.monitor.yml',
          status: MonitorCheckStatus.failed,
          attempts: 1,
          maxAttempts: 1,
          durationMs: 1,
          steps: [execution.result],
          recovered: false,
          missedRuns: 0,
          overlapSkipped: 0,
        },
      ],
      notifications: [],
      diagnostics: [],
    });
    const validate = new Ajv({ allErrors: true, allowUnionTypes: true }).compile(
      monitorRunReportSchema,
    );
    expect(validate(JSON.parse(JSON.stringify(report))), JSON.stringify(validate.errors)).toBe(
      true,
    );
  });

  it('counts no script for a step without scripts', async () => {
    const handle = await startServer('/items');
    const execution = await run({ request: { method: 'GET', url: `${handle.origin}/items` } });
    expect(execution.result).toMatchObject({ logLines: [], scriptsRun: 0, scriptsPassed: 0 });
  });

  it('fails a pause step that has scripts as configuration', async () => {
    const execution = await run({ pause: '1s', scripts: { before: "log('x');" } });
    expect(execution.result.status).toBe(MonitorStepStatus.failed);
    expect(execution.result.failure?.kind).toBe(MonitorFailureKind.configuration);
  });
});
