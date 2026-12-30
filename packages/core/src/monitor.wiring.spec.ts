import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FailOnThreshold } from '@stainlex/diagnostics';
import type * as monitorPackage from '@stainlex/monitor';
import {
  DenoScriptSandbox,
  type IHttpRequester,
  type IMonitorCore,
  type IMonitorBuildSource,
  type IMonitorModuleParts,
  monitorCheckFileSchema,
  MonitorBundleTarget,
  monitorRunReportSchema,
} from '@stainlex/monitor';
import { SecretSentinelScanner } from '@stainlex/monitor/test-support';
import {
  RoutingMonitorStateStore,
  RoutingRunReportStore,
  S3RunReportStore,
} from '@stainlex/monitor-runners';
import { Ajv } from 'ajv';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from './core.module.js';
import type { ICoreOptions } from './interfaces/i-core-options.js';
import { BuildService } from './services/build.service.js';

/** The acme M0 fixture: a workspace, a config and a spec that build. */
const acmeDirectory = fileURLToPath(new URL('../../../test/fixtures/acme/m0/', import.meta.url));

/** The cards fixture: a config and a spec whose responses declare schemas. */
const cardsDirectory = fileURLToPath(
  new URL('../../../test/fixtures/monitor/cards/', import.meta.url),
);

/** The parts each `createMonitorModule` call was given, newest last. */
const capturedParts: IMonitorModuleParts[] = [];

vi.mock('@stainlex/monitor', async (importOriginal) => {
  const original = await importOriginal<typeof monitorPackage>();
  return {
    ...original,
    createMonitorModule: (parts: IMonitorModuleParts): IMonitorCore => {
      capturedParts.push(parts);
      return original.createMonitorModule(parts);
    },
  };
});

/** The fixed ports every core here is built with. */
const fixedOptions: ICoreOptions = {
  clock: { now: () => new Date(0) },
  random: { nextFloat: () => 0.5 },
};

/**
 * Builds a core and returns the parts its monitor was built from.
 *
 * @param options - the core's options.
 * @returns the parts `monitor.wiring.ts` passed to `createMonitorModule`.
 */
function buildMonitorParts(options: ICoreOptions): IMonitorModuleParts {
  // The monitor is made when it is first read.
  expect(createStainlexCore(options).monitor).toBeDefined();
  const parts = capturedParts.at(-1);
  if (parts === undefined) {
    throw new Error('createStainlexCore did not build the monitor');
  }
  return parts;
}

/**
 * A build source starting in a directory, with every input discovered.
 *
 * @param startDirectory - where discovery starts.
 * @returns the source.
 */
function createBuildSource(startDirectory: string): IMonitorBuildSource {
  return {
    startDirectory,
    configOverride: null,
    specOverrides: [],
    isVerbose: false,
    allowRemoteRefs: false,
  };
}

describe('createMonitorMethods (F48, task 912)', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-monitor-wiring-'));

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('exposes monitor on the core', async () => {
    const { monitor } = createStainlexCore(fixedOptions);
    expect(monitor.checkFileSchema).toBe(monitorCheckFileSchema);
    expect(monitor.runReportSchema).toBe(monitorRunReportSchema);
    const ajv = new Ajv({ allErrors: true, allowUnionTypes: true });
    expect(() => ajv.compile(monitor.runReportSchema)).not.toThrow();
    const source = createBuildSource(temporaryRoot);
    const generated = await monitor.generate({
      buildSource: source,
      outputDirectory: temporaryRoot,
      isDryRun: true,
    });
    expect(generated.diagnostics.map(({ code }) => code)).toEqual(['Monitor/ApiModelUnavailable']);
  });

  it('returns null from loadApiModel with no config', async () => {
    const parts = buildMonitorParts(fixedOptions);
    await expect(parts.loadApiModel.load(createBuildSource(temporaryRoot))).resolves.toBeNull();
  });

  it('maps IMonitorBuildSource to the pipeline request', async () => {
    const inspectModel = vi.spyOn(BuildService.prototype, 'inspectModel');
    const parts = buildMonitorParts(fixedOptions);
    const source: IMonitorBuildSource = {
      startDirectory: acmeDirectory,
      configOverride: 'stainlex.yml',
      specOverrides: ['openapi.yml'],
      isVerbose: true,
      allowRemoteRefs: false,
    };
    const apiModel = await parts.loadApiModel.load(source);
    expect(inspectModel).toHaveBeenCalledWith({
      startDirectory: acmeDirectory,
      configOverride: 'stainlex.yml',
      specOverrides: ['openapi.yml'],
      isVerbose: true,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.never,
      isTestStepSkipped: false,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    });
    expect(apiModel?.model.resources.length).toBeGreaterThan(0);
    expect(apiModel?.spec.path).toMatch(/openapi\.yml$/);
  });

  it('binds DenoScriptSandbox, resolving no Deno while the core is built (task 957)', () => {
    vi.stubEnv('STAINLEX_TOOLCHAIN_DENO', join(temporaryRoot, 'no-such-deno'));
    vi.stubEnv('PATH', temporaryRoot);
    try {
      expect(buildMonitorParts(fixedOptions).scriptSandbox).toBeInstanceOf(DenoScriptSandbox);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('resolves the Deno setup environment through EnvService (task 1114)', () => {
    vi.stubEnv('STAINLEX_CACHE_DIR', join(temporaryRoot, 'cache'));
    vi.stubEnv('STAINLEX_DENO_DIR', join(temporaryRoot, 'chosen-deno-dir'));
    vi.stubEnv('STAINLEX_DENO_RELEASE_URL', 'http://127.0.0.1:9000/deno');
    vi.stubEnv('NPM_CONFIG_REGISTRY', 'http://127.0.0.1:9000/npm/');
    try {
      expect(buildMonitorParts(fixedOptions).denoSetupEnvironment).toEqual({
        cacheDirectory: join(temporaryRoot, 'cache'),
        denoDirectory: join(temporaryRoot, 'chosen-deno-dir'),
        releaseUrl: 'http://127.0.0.1:9000/deno',
        npmRegistry: 'http://127.0.0.1:9000/npm/',
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('uses a part override in place of the bound adapter', () => {
    const httpRequester: IHttpRequester = { send: vi.fn() };
    const parts = buildMonitorParts({ ...fixedOptions, monitorPartOverrides: { httpRequester } });
    expect(parts.httpRequester).toBe(httpRequester);
    expect(parts.clock).toBe(fixedOptions.clock);
    expect(buildMonitorParts(fixedOptions).httpRequester).not.toBe(httpRequester);
  });

  it('binds the routing stores, so a gs:// path reaches Cloud Storage and a file path stays on disk (M16 task 1041)', async () => {
    const send = vi.fn<IHttpRequester['send']>();
    const parts = buildMonitorParts({
      ...fixedOptions,
      monitorPartOverrides: { httpRequester: { send } },
    });
    expect(parts.stateStore).toBeInstanceOf(RoutingMonitorStateStore);
    expect(parts.reportStore).toBeInstanceOf(RoutingRunReportStore);
    send.mockResolvedValue({
      status: 500,
      headers: {},
      body: new Uint8Array(),
      timeMs: 0,
      failure: null,
    });
    const cloudRead = await parts.stateStore.read('gs://bucket/state.json');
    expect(cloudRead.isAccessFailure).toBe(true);
    expect(send).toHaveBeenCalled();
    send.mockClear();
    await parts.stateStore.read(join(temporaryRoot, 'absent-state.json'));
    expect(send).not.toHaveBeenCalled();
  });

  it('writes an s3 dashboard to the bucket and nothing to disk', async () => {
    const root = mkdtempSync(join(temporaryRoot, 's3-dashboard-'));
    const putToBucket = vi.spyOn(S3RunReportStore.prototype, 'write').mockResolvedValue();
    const parts = buildMonitorParts({ ...fixedOptions, startDirectory: root });

    await parts.reportStore.write('s3://bucket/dashboard/index.html', ['<html></html>']);

    expect(putToBucket).toHaveBeenCalledWith('s3://bucket/dashboard/index.html', ['<html></html>']);
    expect(readdirSync(root)).toEqual([]);
  });

  it('bundles with no secret value in any file: the sentinel scan of the output (M16 task 1011)', async () => {
    const scanner = new SecretSentinelScanner(2);
    vi.stubEnv('API_TOKEN', scanner.values[0] ?? '');
    vi.stubEnv('SLACK_WEBHOOK', scanner.values[1] ?? '');
    const root = mkdtempSync(join(temporaryRoot, 'bundle-'));
    const checkDirectory = join(root, 'monitors');
    mkdirSync(checkDirectory);
    writeFileSync(
      join(checkDirectory, 'cards.monitor.yml'),
      [
        'name: cards',
        "slack: { webhook: '{{env.SLACK_WEBHOOK}}' }",
        'steps:',
        '  - request:',
        '      method: GET',
        '      path: /cards/c1',
        "      headers: { authorization: 'Bearer {{env.API_TOKEN}}' }",
        '    assert:',
        '      - matchesSchema: true',
        '',
      ].join('\n'),
    );
    const runtimeDirectory = join(root, 'runtime');
    mkdirSync(join(runtimeDirectory, 'aws-lambda'), { recursive: true });
    writeFileSync(join(runtimeDirectory, 'aws-lambda', 'index.mjs'), 'export {};\n');
    const outputDirectory = join(root, 'out');
    try {
      const outcome = await createStainlexCore(fixedOptions).monitor.bundle({
        target: MonitorBundleTarget.awsLambda,
        checkDirectory,
        outputDirectory,
        buildSource: createBuildSource(cardsDirectory),
        runtimeDirectory,
        toolchain: { resolve: () => join(root, 'no-deno') },
        denoDirectory: join(root, 'no-deno-dir'),
      });

      expect(outcome.isFailing).toBe(false);
      expect(outcome.summary?.validators).toBeGreaterThan(3);
      const files = readdirSync(outputDirectory, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name));
      expect(files).toHaveLength(3);
      expect(await scanner.scanFiles(files)).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
