import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type ILoadedScenario,
  ScenarioOutcomeKind,
  TargetExceptionKind,
} from '@stainlex/conformance';
import type { ISdkModel } from '@stainlex/sdk-model';
import {
  type IChildProcessOutcome,
  type IChildProcessRequest,
  type IConformanceDriver,
  type IToolCommand,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConformanceBuildVariantUnknownException } from '../exceptions/conformance-build-variant-unknown.exception.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IConformanceRunnerParts } from '../interfaces/i-conformance-runner-parts.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { ConformanceRunnerService } from './conformance-runner.service.js';
import {
  createLoadedScenario,
  fakeDriver,
  nodeToolchain,
  passingChildOutcome,
  passingOutcome,
  toPassedResult,
  unfilteredRequest,
  writeFixtureSources,
} from './conformance-runner.spec-support.js';

/** The stub driver's first prepare command. */
const firstPrepareCommand: IToolCommand = {
  command: 'fake-compiler/bin/first',
  toolchain: ToolchainKind.nodePackage,
  args: ['--first'],
  env: [{ name: 'STAINLEX_PROBE', value: 'prepared' }],
};

/** The stub driver's second prepare command. */
const secondPrepareCommand: IToolCommand = {
  command: 'fake-compiler/bin/second',
  toolchain: ToolchainKind.nodePackage,
  args: ['--second'],
};

/** What the stub parts record. */
interface IVariantRecorded {
  /** Each build request, in order. */
  builds: IBuildRequest[];
  /** The staged config each build started from, read when it started. */
  configs: string[];
  /** Each prepare command's child-process request, in order. */
  prepares: IChildProcessRequest[];
  /** Each scenario run's result id and run command. */
  runs: string[];
}

describe('ConformanceRunnerService, driver port v2 (M5 task 402)', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-conformance-variants-'));
  let model: ISdkModel;
  let counter = 0;

  beforeAll(async () => {
    model = await buildAcmeSdkModel();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Recording parts over a fresh directory holding the scenarios' fixtures.
   *
   * @param driver - the one driver.
   * @param scenarios - what the loader returns.
   * @returns the parts and what they record.
   */
  function createParts(
    driver: IConformanceDriver,
    scenarios: ILoadedScenario[],
  ): { parts: IConformanceRunnerParts; recorded: IVariantRecorded } {
    counter += 1;
    const recorded: IVariantRecorded = { builds: [], configs: [], prepares: [], runs: [] };
    const fixturesDirectory = join(temporaryRoot, `run-${counter}`, 'fixtures');
    writeFixtureSources(fixturesDirectory, scenarios);
    const parts: IConformanceRunnerParts = {
      buildWithModel: (request) => {
        recorded.builds.push(request);
        recorded.configs.push(readFileSync(join(request.startDirectory, 'stainless.yml'), 'utf8'));
        return Promise.resolve({ outcome: passingOutcome, model });
      },
      loadScenarios: () => Promise.resolve(scenarios),
      runScenario: (loaded, context) => {
        recorded.runs.push(`${loaded.id} ${context.runCommand.command}`);
        return Promise.resolve(toPassedResult(loaded));
      },
      runChildProcess: (request) => {
        recorded.prepares.push(request);
        return Promise.resolve(passingChildOutcome);
      },
      resolveInstalledPath: (_target, specifier) => join('/installed', specifier),
      toolchain: nodeToolchain,
      drivers: [driver],
      fixturesDirectory,
      builtFixturesDirectory: join(temporaryRoot, `run-${counter}`, '.fixtures'),
      cpuCount: 1,
      compileTimeoutMs: 1_000,
      prepareCachedEnvironment: () => Promise.resolve(),
      resolveProcessEnvironment: () => ({}),
    };
    return { parts, recorded };
  }

  it('prepare commands run in order, in the fixture root, with their env', async () => {
    const driver: IConformanceDriver = {
      ...fakeDriver,
      prepareCommands: () => [firstPrepareCommand, secondPrepareCommand],
    };
    const { parts, recorded } = createParts(driver, [createLoadedScenario('smoke', 'basic')]);

    await new ConformanceRunnerService(parts).run(unfilteredRequest);

    const fixtureRoot = join(parts.builtFixturesDirectory, 'fake-default', 'basic');
    expect(
      recorded.prepares.map(({ args, cwd, environment }) => ({ args, cwd, environment })),
    ).toEqual([
      {
        args: [join('/installed', 'fake-compiler/bin/first'), '--first'],
        cwd: fixtureRoot,
        environment: { STAINLEX_PROBE: 'prepared' },
      },
      {
        args: [join('/installed', 'fake-compiler/bin/second'), '--second'],
        cwd: fixtureRoot,
        environment: {},
      },
    ]);
  });

  it('a failing prepare command ends the preparation', async () => {
    const driver: IConformanceDriver = {
      ...fakeDriver,
      prepareCommands: () => [firstPrepareCommand, secondPrepareCommand],
    };
    const { parts, recorded } = createParts(driver, [createLoadedScenario('smoke', 'basic')]);
    const failing = new ConformanceRunnerService({
      ...parts,
      runChildProcess: (request): Promise<IChildProcessOutcome> => {
        recorded.prepares.push(request);
        return Promise.resolve({ ...passingChildOutcome, exitCode: 1 });
      },
    }).run(unfilteredRequest);

    await expect(failing).rejects.toThrow("The conformance fixture 'basic' did not build");
    expect(recorded.prepares).toHaveLength(1);
  });

  it('one result per run variant, each on its own run command', async () => {
    const driver: IConformanceDriver = {
      ...fakeDriver,
      runVariants: ['sync', 'async'],
      runCommand: (directory, runVariant) => ({
        command: join(directory, 'build', `${runVariant}.js`),
        toolchain: ToolchainKind.nodePackage,
        args: [],
      }),
    };
    const { parts, recorded } = createParts(driver, [
      createLoadedScenario('first', 'basic'),
      createLoadedScenario('second', 'basic'),
    ]);

    const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

    const fixtureRoot = join(parts.builtFixturesDirectory, 'fake-default', 'basic');
    expect(report.results.map(({ id, outcome }) => `${id} ${outcome}`)).toEqual([
      'first@default/sync pass',
      'first@default/async pass',
      'second@default/sync pass',
      'second@default/async pass',
    ]);
    expect(recorded.runs).toEqual([
      `first@default/sync ${join(fixtureRoot, 'build', 'sync.js')}`,
      `first@default/async ${join(fixtureRoot, 'build', 'async.js')}`,
      `second@default/sync ${join(fixtureRoot, 'build', 'sync.js')}`,
      `second@default/async ${join(fixtureRoot, 'build', 'async.js')}`,
    ]);
    expect(recorded.builds).toHaveLength(1);
  });

  it('two build variants build twice, each with its overlay in the built config', async () => {
    const driver: IConformanceDriver = {
      ...fakeDriver,
      buildVariants: [
        { name: 'v1', targetOptions: {} },
        { name: 'v2', targetOptions: { enable_v2: true } },
      ],
    };
    const { parts, recorded } = createParts(driver, [createLoadedScenario('smoke', 'basic')]);

    const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

    expect(recorded.builds.map(({ startDirectory }) => startDirectory)).toEqual([
      join(parts.builtFixturesDirectory, 'fake-v1', 'basic', 'source'),
      join(parts.builtFixturesDirectory, 'fake-v2', 'basic', 'source'),
    ]);
    expect(recorded.configs).toEqual([
      '# basic\n\ntargets:\n  fake:\n    package_name: acme\n',
      '# basic\n\ntargets:\n  fake:\n    package_name: acme\n    options:\n      enable_v2: true\n',
    ]);
    expect(report.results.map(({ id }) => id)).toEqual(['smoke@v1/default', 'smoke@v2/default']);
  });

  it('--build-variant v2 builds and runs only v2, and the ids still name it (M5 task 463)', async () => {
    const driver: IConformanceDriver = {
      ...fakeDriver,
      buildVariants: [
        { name: 'v1', targetOptions: {} },
        { name: 'v2', targetOptions: { enable_v2: true } },
      ],
    };
    const { parts, recorded } = createParts(driver, [createLoadedScenario('smoke', 'basic')]);

    const report = await new ConformanceRunnerService(parts).run({
      ...unfilteredRequest,
      buildVariant: 'v2',
    });

    expect(recorded.builds.map(({ startDirectory }) => startDirectory)).toEqual([
      join(parts.builtFixturesDirectory, 'fake-v2', 'basic', 'source'),
    ]);
    expect(report.results.map(({ id }) => id)).toEqual(['smoke@v2/default']);
  });

  it('a --build-variant the driver lacks throws ConformanceBuildVariantUnknownException before any build', async () => {
    const driver: IConformanceDriver = {
      ...fakeDriver,
      buildVariants: [
        { name: 'v1', targetOptions: {} },
        { name: 'v2', targetOptions: { enable_v2: true } },
      ],
    };
    const { parts, recorded } = createParts(driver, [createLoadedScenario('smoke', 'basic')]);

    const run = new ConformanceRunnerService(parts).run({
      ...unfilteredRequest,
      buildVariant: 'v3',
    });

    await expect(run).rejects.toBeInstanceOf(ConformanceBuildVariantUnknownException);
    await expect(run).rejects.toThrow(
      "The fake conformance driver has no build variant 'v3'. Its build variants: v1, v2.",
    );
    expect(recorded.builds).toEqual([]);
  });

  it('a build variant exception applies under that variant only', async () => {
    const driver: IConformanceDriver = {
      ...fakeDriver,
      buildVariants: [
        { name: 'v1', targetOptions: {} },
        { name: 'v2', targetOptions: { enable_v2: true } },
      ],
    };
    const loaded = createLoadedScenario('smoke', 'basic');
    loaded.scenario.targetExceptions = [
      {
        target: 'fake',
        kind: TargetExceptionKind.notApplicable,
        owner: 'F23',
        reason: 'v1 only',
        buildVariant: 'v1',
      },
    ];
    const { parts, recorded } = createParts(driver, [loaded]);

    const report = await new ConformanceRunnerService(parts).run(unfilteredRequest);

    expect(report.results.map(({ id, outcome }) => [id, outcome])).toEqual([
      ['smoke@v1/default', ScenarioOutcomeKind.notApplicable],
      ['smoke@v2/default', ScenarioOutcomeKind.pass],
    ]);
    expect(recorded.builds).toHaveLength(1);
  });

  it("the overlay keeps the fixture's own target block and its bytes, and writes the SDK to the driver's folder", async () => {
    const driver: IConformanceDriver = { ...fakeDriver, sdkDirectoryName: 'sdk-fake' };
    const { parts, recorded } = createParts(driver, [createLoadedScenario('smoke', 'own')]);
    const config =
      'targets:\n  fake: { package_name: conformance-own }\n  other: { package_name: x }\n';
    const fixtureDirectory = join(parts.fixturesDirectory, 'own');
    writeFileSync(join(fixtureDirectory, 'stainless.yml'), config);
    mkdirSync(join(fixtureDirectory, '.stainless'), { recursive: true });
    writeFileSync(
      join(fixtureDirectory, '.stainless', 'workspace.json'),
      JSON.stringify({
        openapi_spec: '../openapi.yml',
        stainless_config: '../stainless.yml',
        targets: {
          fake: { output_path: '../../../.fixtures/own/sdk' },
          other: { output_path: '../../../.fixtures/own/sdk' },
        },
      }),
    );

    await new ConformanceRunnerService(parts).run(unfilteredRequest);

    const stagedSource = recorded.builds[0]?.startDirectory ?? '';
    expect(recorded.configs).toEqual([config]);
    expect(
      JSON.parse(readFileSync(join(stagedSource, '.stainless', 'workspace.json'), 'utf8')),
    ).toEqual({
      openapi_spec: '../openapi.yml',
      stainless_config: '../stainless.yml',
      targets: { fake: { output_path: '../../sdk-fake' } },
    });
    expect(readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8')).toBe(config);
  });

  it('a fixture whose workspace file has no entry for the target still writes the SDK to the driver folder', async () => {
    const driver: IConformanceDriver = { ...fakeDriver, sdkDirectoryName: 'sdk-fake' };
    const { parts, recorded } = createParts(driver, [createLoadedScenario('smoke', 'basic')]);

    await new ConformanceRunnerService(parts).run(unfilteredRequest);

    const stagedSource = recorded.builds[0]?.startDirectory ?? '';
    const stagedWorkspace: unknown = JSON.parse(
      readFileSync(join(stagedSource, '.stainless', 'workspace.json'), 'utf8'),
    );
    expect(stagedWorkspace).toEqual({
      stainless_config: '../stainless.yml',
      targets: { fake: { output_path: '../../sdk-fake' } },
    });
  });

  describe('the driver overlay default', () => {
    const overlayDriver: IConformanceDriver = {
      ...fakeDriver,
      fixtureOverlayDefault: (fixture) => ({
        keyPath: ['options', 'module'],
        value: `example.invalid/${fixture}`,
        unlessSet: [['module_path'], ['options', 'module']],
      }),
    };

    it('is written when the fixture sets none of the keys it stands in for, before the variant options', async () => {
      const driver: IConformanceDriver = {
        ...overlayDriver,
        buildVariants: [{ name: 'default', targetOptions: { enable_v2: true } }],
      };
      const { parts, recorded } = createParts(driver, [createLoadedScenario('smoke', 'basic')]);

      await new ConformanceRunnerService(parts).run(unfilteredRequest);

      expect(recorded.configs).toEqual([
        '# basic\n\ntargets:\n  fake:\n    package_name: acme\n    options:\n      module: example.invalid/basic\n      enable_v2: true\n',
      ]);
    });

    it("is not written over a fixture's own key", async () => {
      const { parts, recorded } = createParts(overlayDriver, [
        createLoadedScenario('smoke', 'own'),
      ]);
      const config = 'targets:\n  fake: { package_name: own, module_path: own.invalid/x }\n';
      writeFileSync(join(parts.fixturesDirectory, 'own', 'stainless.yml'), config);

      await new ConformanceRunnerService(parts).run(unfilteredRequest);

      expect(recorded.configs).toEqual([config]);
    });
  });
});
