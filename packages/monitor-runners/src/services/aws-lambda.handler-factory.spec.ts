import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  AjvCompilingValidatorSource,
  denoRegistryRecordName,
  lambdaLayerPaths,
  MonitorBundleTarget,
  RefusingMailTransport,
  type IHttpRequester,
  type IMonitorDataModule,
  type IMonitorHttpRequest,
} from '@stainlex/monitor';
import type {
  IChildProcessOutcome,
  IChildProcessRequest,
  IProcessRunner,
} from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { runnerEnvironmentVariables } from '../constants/runner-environment.constant.js';
import type { ISpecLambdaAdapters } from './spec-lambda-adapters.spec-support.js';
import type { IRunnerEnvironment } from '../ports/runner-environment.port.js';
import { createLambdaHandler } from './aws-lambda.handler-factory.js';
import { InMemoryS3ObjectClient } from './in-memory-s3.spec-support.js';
import { buildSpecCheckFile } from './spec-check-file.spec-support.js';

const bucket = 'monitor-bucket';
const slackHook = 'https://hooks.slack.test/services/T000/B000/secret-token';

/** A fake `IRunnerEnvironment` over fixed variables. */
function fakeEnvironment(variables: Record<string, string>): IRunnerEnvironment {
  return { read: () => variables };
}

/** A data module over check files, whose validators are the ones Ajv compiles. */
function fakeData(checks: readonly string[], hasScripts = false): IMonitorDataModule {
  const validators = new AjvCompilingValidatorSource();
  return {
    target: MonitorBundleTarget.awsLambda,
    cliVersion: '1.2.3',
    files: checks.map((text, index) => ({ path: `monitors/check-${index}.monitor.yml`, text })),
    apiModel: null,
    hasScripts,
    createPrecompiledValidators: () => ({
      checkFile: validators.checkFile(),
      environmentsFile: validators.environmentsFile(),
      state: validators.state(),
      responses: {},
    }),
  };
}

/** The adapters over memory: the requests sent are recorded, every one answered with `status`. */
function fakeAdapters(status = 200, body = ''): ISpecLambdaAdapters {
  const s3Client = new InMemoryS3ObjectClient();
  const sent: IMonitorHttpRequest[] = [];
  const processRequests: IChildProcessRequest[] = [];
  const httpRequester: IHttpRequester = {
    send: (request) => {
      sent.push(request);
      return Promise.resolve({
        status: request.url === slackHook ? 200 : status,
        headers: {},
        body: new TextEncoder().encode(request.url === slackHook ? '' : body),
        timeMs: 1,
        failure: null,
      });
    },
  };
  const processRunner: IProcessRunner = {
    run: (request: IChildProcessRequest): Promise<IChildProcessOutcome> => {
      processRequests.push(request);
      return Promise.resolve({
        exitCode: null,
        signal: null,
        timedOut: false,
        spawnError: 'recorded, not started',
        stdout: '',
        stderr: '',
        output: '',
        outputHead: '',
        outputChars: 0,
        isOutputCut: false,
      });
    },
  };
  return {
    adapters: {
      s3Client,
      httpRequester,
      processRunner,
      createMailTransport: () => new RefusingMailTransport(),
    },
    s3Client,
    sent,
    processRequests,
  };
}

const baseVariables = { [runnerEnvironmentVariables.bucket]: bucket };

describe('createLambdaHandler (F48, M16 task 1021)', () => {
  it("runs the bundle's due checks once per call", async () => {
    const { adapters, s3Client, sent } = fakeAdapters();
    const handler = createLambdaHandler(
      fakeData([buildSpecCheckFile({ name: 'a' })]),
      fakeEnvironment(baseVariables),
      adapters,
    );

    const first = await handler();
    const second = await handler();

    expect(first).toEqual({
      checks: 1,
      failed: 0,
      messagesSent: 0,
      deliveriesFailed: 0,
      isLeaseHeld: false,
    });
    expect(second.checks).toBe(0);
    expect(sent.map(({ url }) => url)).toEqual(['https://example.test/ok']);
    expect(s3Client.objects.has(`${bucket}/monitor-state.json`)).toBe(true);
  });

  it("passes the adapter's environment to the run", async () => {
    const { adapters, sent } = fakeAdapters();
    const handler = createLambdaHandler(
      fakeData([
        buildSpecCheckFile({ name: 'a', url: 'https://example.test/{{env.TARGET_PATH}}' }),
      ]),
      fakeEnvironment({ ...baseVariables, TARGET_PATH: 'from-the-adapter' }),
      adapters,
    );

    await handler();

    expect(sent.map(({ url }) => url)).toEqual(['https://example.test/from-the-adapter']);
  });

  it('runs every check in the environment the deploy names', async () => {
    const { adapters, sent } = fakeAdapters();
    const environmentsFile = [
      'environments:',
      '  staging:',
      '    baseUrl: https://staging.example.test',
      '',
    ].join('\n');
    const data = fakeData([buildSpecCheckFile({ name: 'a', path: '/ok' })]);
    const handler = createLambdaHandler(
      {
        ...data,
        files: [...data.files, { path: 'monitors/environments.yml', text: environmentsFile }],
      },
      fakeEnvironment({ ...baseVariables, [runnerEnvironmentVariables.environment]: 'staging' }),
      adapters,
    );

    await handler();

    expect(sent.map(({ url }) => url)).toEqual(['https://staging.example.test/ok']);
  });

  it('uses the refusing sandbox when the bundle has no scripts', async () => {
    const { adapters } = fakeAdapters();
    const handler = createLambdaHandler(
      fakeData([buildSpecCheckFile({ name: 'a', script: 'log(1)' })]),
      fakeEnvironment(baseVariables),
      adapters,
    );

    const summary = await handler();

    expect(summary).toMatchObject({ checks: 1, failed: 1 });
  });

  it('names the report s3://<bucket>/reports/<time>.html on the card', async () => {
    const { adapters, s3Client, sent } = fakeAdapters();
    const handler = createLambdaHandler(
      fakeData([buildSpecCheckFile({ name: 'a', status: 500, isRouted: true })]),
      fakeEnvironment({ ...baseVariables, SLACK_HOOK: slackHook }),
      adapters,
    );

    const summary = await handler();

    const reportKey = [...s3Client.objects.keys()].find((key) => key.includes('/reports/'));
    expect(reportKey).toMatch(/^monitor-bucket\/reports\/\d{4}-\d{2}-\d{2}T[\d-]+\.\d{3}Z\.html$/);
    const card = sent.find(({ url }) => url === slackHook);
    expect(summary.messagesSent).toBe(1);
    expect(new TextDecoder().decode(card?.body)).toContain(`s3://${reportKey}`);
  });

  it('fails the cold start without echoing a value when the bucket is unset or malformed', () => {
    const { adapters } = fakeAdapters();
    const build =
      (variables: Record<string, string>): (() => unknown) =>
      () =>
        createLambdaHandler(fakeData([]), fakeEnvironment(variables), adapters);

    expect(build({})).toThrow('STAINLEX_MONITOR_BUCKET is not set');
    expect(build({ STAINLEX_MONITOR_BUCKET: 'secret-bucket/with-slash' })).toThrow(
      /STAINLEX_MONITOR_BUCKET is not a bucket name/,
    );
    expect(build({ STAINLEX_MONITOR_BUCKET: 'secret-bucket/with-slash' })).not.toThrow(
      /secret-bucket/,
    );
  });

  it('writes no history when STAINLEX_MONITOR_HISTORY is not set', async () => {
    const { adapters, s3Client } = fakeAdapters();
    await createLambdaHandler(
      fakeData([buildSpecCheckFile({ name: 'a' })]),
      fakeEnvironment(baseVariables),
      adapters,
    )();

    expect([...s3Client.objects.keys()].filter((key) => key.includes('history/'))).toEqual([]);
  });

  it('m17-history-acceptance-1 end to end: a run under STAINLEX_MONITOR_HISTORY writes its record and summary to S3', async () => {
    const { adapters, s3Client } = fakeAdapters();
    const summary = await createLambdaHandler(
      fakeData([buildSpecCheckFile({ name: 'a' })]),
      fakeEnvironment({ ...baseVariables, STAINLEX_MONITOR_HISTORY: `s3://${bucket}/team` }),
      adapters,
    )();

    expect(summary.checks).toBe(1);
    const historyKeys = [...s3Client.objects.keys()].filter((key) => key.includes('history/'));
    expect(historyKeys).toHaveLength(4);
    expect(historyKeys.filter((key) => key.includes('/history/days/default/'))).toHaveLength(1);
    expect(
      historyKeys.filter((key) => key.startsWith(`${bucket}/team/history/runs/default/`)),
    ).toHaveLength(1);
    expect(historyKeys).toContain(`${bucket}/team/history/summary/default.json`);
    expect(historyKeys).toContain(`${bucket}/team/history/feed/default.json`);
  });

  it('rewrites the dashboard under STAINLEX_MONITOR_DASHBOARD after the history, and writes none without it', async () => {
    const { adapters, s3Client } = fakeAdapters();
    await createLambdaHandler(
      fakeData([buildSpecCheckFile({ name: 'a' })]),
      fakeEnvironment({
        ...baseVariables,
        STAINLEX_MONITOR_HISTORY: `s3://${bucket}/team`,
        STAINLEX_MONITOR_DASHBOARD: `s3://${bucket}/site`,
      }),
      adapters,
    )();
    const siteKeys = [...s3Client.objects.keys()].filter((key) =>
      key.startsWith(`${bucket}/site/`),
    );
    expect(siteKeys).toEqual(expect.arrayContaining([`${bucket}/site/index.html`]));
    const without = fakeAdapters();
    await createLambdaHandler(
      fakeData([buildSpecCheckFile({ name: 'a' })]),
      fakeEnvironment({ ...baseVariables, STAINLEX_MONITOR_HISTORY: `s3://${bucket}/team` }),
      without.adapters,
    )();
    expect([...without.s3Client.objects.keys()].filter((key) => key.includes('/site/'))).toEqual(
      [],
    );
  });

  it('leaves excerpts out on Lambda when switched off', async () => {
    const dashboardPages = async (switchedOff: string): Promise<string> => {
      const { adapters, s3Client } = fakeAdapters(500, 'excerpt-marker-body');
      await createLambdaHandler(
        fakeData([buildSpecCheckFile({ name: 'a' })]),
        fakeEnvironment({
          ...baseVariables,
          STAINLEX_MONITOR_HISTORY: `s3://${bucket}/team`,
          STAINLEX_MONITOR_DASHBOARD: `s3://${bucket}/site`,
          STAINLEX_MONITOR_NO_EXCERPTS: switchedOff,
        }),
        adapters,
      )();
      return [...s3Client.objects]
        .filter(([key]) => key.startsWith(`${bucket}/site/`))
        .map(([, text]) => text)
        .join('');
    };

    expect(await dashboardPages('')).toContain('excerpt-marker-body');
    expect(await dashboardPages('true')).not.toContain('excerpt-marker-body');
  });

  it('fails the cold start without echoing it when STAINLEX_MONITOR_HISTORY is not an s3:// path (F48 M17, task 1213)', () => {
    const { adapters } = fakeAdapters();
    const build =
      (history: string): (() => unknown) =>
      () =>
        createLambdaHandler(
          fakeData([]),
          fakeEnvironment({ ...baseVariables, STAINLEX_MONITOR_HISTORY: history }),
          adapters,
        );

    for (const history of [
      '/tmp/secret-history',
      'gs://secret-history/x',
      's3:///secret-history',
    ]) {
      expect(build(history)).toThrow(
        'STAINLEX_MONITOR_HISTORY is not an s3://<bucket>/<prefix> path',
      );
      expect(build(history)).not.toThrow(/secret-history/);
    }
    expect(build('s3://hist/team')).not.toThrow();
    expect(build('s3://hist')).not.toThrow();
    expect(build('')).not.toThrow();
  });

  it('runs a script on the layer mounted at /opt', async () => {
    const { adapters, processRequests } = fakeAdapters();
    const handler = createLambdaHandler(
      fakeData([buildSpecCheckFile({ name: 'a', script: 'log(1)' })], true),
      fakeEnvironment({ ...baseVariables, STAINLEX_TOOLCHAIN_DENO: '/opt/bin/deno' }),
      adapters,
    );

    await handler();

    const [request] = processRequests;
    expect(request?.command).toBe('/opt/bin/deno');
    expect(request?.environment).toMatchObject({ DENO_DIR: resolve('/opt/deno-dir') });
    expect(request?.args.at(-1)).toBe(resolve('/opt/sandbox/runscope-shim.ts'));
  });

  it("passes the mirror the layer's DENO_DIR was cached against to Deno", async () => {
    const layer = mkdtempSync(join(tmpdir(), 'stainlex-lambda-layer-'));
    try {
      const layerDenoDirectory = join(layer, lambdaLayerPaths.denoDirectory, '..', 'deno-dir');
      mkdirSync(layerDenoDirectory, { recursive: true });
      writeFileSync(join(layerDenoDirectory, denoRegistryRecordName), 'http://127.0.0.1:4874/');
      const { adapters, processRequests } = fakeAdapters();
      const denoPath = join(layerDenoDirectory, '..', 'bin', 'deno');
      const handler = createLambdaHandler(
        fakeData([buildSpecCheckFile({ name: 'a', script: 'log(1)' })], true),
        fakeEnvironment({ ...baseVariables, STAINLEX_TOOLCHAIN_DENO: denoPath }),
        adapters,
      );

      await handler();

      expect(processRequests[0]?.environment).toMatchObject({
        DENO_DIR: resolve(layerDenoDirectory),
        NPM_CONFIG_REGISTRY: 'http://127.0.0.1:4874/',
      });
    } finally {
      rmSync(layer, { recursive: true, force: true });
    }
  });

  it('fails the cold start when the bundle has scripts and Deno is not named', () => {
    const { adapters } = fakeAdapters();

    expect(() =>
      createLambdaHandler(fakeData([], true), fakeEnvironment(baseVariables), adapters),
    ).toThrow('STAINLEX_TOOLCHAIN_DENO is not set');
  });
});
