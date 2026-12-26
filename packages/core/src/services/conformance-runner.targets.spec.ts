import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type ILoadedScenario,
  ScenarioOutcomeKind,
  TargetExceptionKind,
} from '@stainlex/conformance';
import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';
import { type IConformanceDriver, singleConformanceBuildVariants } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConformanceBuildVariantUnknownException } from '../exceptions/conformance-build-variant-unknown.exception.js';
import { ConformanceFixtureBuildException } from '../exceptions/conformance-fixture-build.exception.js';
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
  writeFixtureSources,
} from './conformance-runner.spec-support.js';

/** The staged config and workspace file a build started from. */
interface IStagedBuildInput {
  /** The staged `stainlex.yml`. */
  config: string;
  /** The staged `.stainlex/workspace.json`. */
  workspace: string;
}

/** A driver keyed `mcp` that builds the `typescript` target with one `mcp_server` variant. */
const mcpDriver: IConformanceDriver = {
  ...fakeDriver,
  target: 'mcp',
  buildTarget: 'typescript',
  buildVariants: [{ name: 'mcp', targetOptions: { mcp_server: true } }],
};

/** A Go driver whose SDK sits in `sdk-go`, with a `v1` and a `v2` build variant. */
const goDriver: IConformanceDriver = {
  ...fakeDriver,
  target: 'go',
  sdkDirectoryName: 'sdk-go',
  buildVariants: [
    { name: 'v1', targetOptions: {} },
    { name: 'v2', targetOptions: { enable_v2: true } },
  ],
  fixtureOverlayDefault: (fixture) => ({
    keyPath: ['options', 'go_module_path_override'],
    value: `example.com/${fixture}`,
    unlessSet: [['options', 'go_module_path_override']],
  }),
};

/** A driver keyed `cli` that needs the Go SDK beside its own, built with Go's `v2`. */
const cliDriver: IConformanceDriver = {
  ...fakeDriver,
  target: 'cli',
  dependencyTargets: ['go'],
  buildVariants: [{ name: 'v2', targetOptions: {} }],
};

describe('ConformanceRunnerService, build and dependency targets (F20, D177)', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-conformance-targets-'));
  const scenarios: ILoadedScenario[] = [createLoadedScenario('smoke', 'basic')];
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
   * @param drivers - every driver the runner knows.
   * @returns the parts and what each build started from.
   */
  function createParts(drivers: IConformanceDriver[]): {
    parts: IConformanceRunnerParts;
    staged: IStagedBuildInput[];
  } {
    counter += 1;
    const staged: IStagedBuildInput[] = [];
    const fixturesDirectory = join(temporaryRoot, `run-${counter}`, 'fixtures');
    writeFixtureSources(fixturesDirectory, scenarios);
    const parts: IConformanceRunnerParts = {
      buildWithModel: ({ startDirectory }) => {
        staged.push({
          config: readFileSync(join(startDirectory, 'stainlex.yml'), 'utf8'),
          workspace: readFileSync(join(startDirectory, '.stainlex', 'workspace.json'), 'utf8'),
        });
        return Promise.resolve({ outcome: passingOutcome, model });
      },
      loadScenarios: () => Promise.resolve(scenarios),
      runScenario: (loaded) => Promise.resolve(toPassedResult(loaded)),
      runChildProcess: () => Promise.resolve(passingChildOutcome),
      resolveInstalledPath: (_target, specifier) => join('/installed', specifier),
      toolchain: nodeToolchain,
      drivers,
      fixturesDirectory,
      builtFixturesDirectory: join(temporaryRoot, `run-${counter}`, '.fixtures'),
      cpuCount: 1,
      compileTimeoutMs: 1_000,
      prepareCachedEnvironment: () => Promise.resolve(),
      resolveProcessEnvironment: () => ({}),
    };
    return { parts, staged };
  }

  const request = {
    scenarioPatterns: null,
    runtime: null,
    isIsolated: false,
    buildVariant: null,
  };

  it('builds typescript for a driver keyed mcp', async () => {
    const { parts, staged } = createParts([mcpDriver]);

    await new ConformanceRunnerService(parts).run({ ...request, target: 'mcp' });

    expect(staged).toHaveLength(1);
    expect(staged[0]?.config).toContain('typescript:');
    expect(staged[0]?.config).toContain('mcp_server: true');
    expect(staged[0]?.config).not.toContain('mcp:');
    expect(JSON.parse(staged[0]?.workspace ?? '{}')).toMatchObject({
      targets: { typescript: { output_path: expect.stringContaining('sdk') as string } },
    });
    // The fixture is still built under the driver's own key and variant.
    expect(
      readFileSync(
        join(parts.builtFixturesDirectory, 'mcp-mcp', 'basic', 'conformance', 'src', 'driver.js'),
        'utf8',
      ),
    ).toBe('// the driver\n');
  });

  it('stages go beside a cli driver', async () => {
    const { parts, staged } = createParts([cliDriver, goDriver]);

    await new ConformanceRunnerService(parts).run({ ...request, target: 'cli' });

    expect(staged).toHaveLength(1);
    const { config, workspace } = staged[0] ?? { config: '', workspace: '' };
    expect(config).toContain('go:');
    expect(config).toContain('enable_v2: true');
    expect(config).toContain('go_module_path_override: example.com/basic');
    expect(config).not.toContain('v1');
    const { targets } = JSON.parse(workspace) as {
      targets: Record<string, { output_path: string }>;
    };
    expect(Object.keys(targets).sort()).toEqual(['cli', 'go']);
    expect(targets.go?.output_path.endsWith('/sdk-go')).toBe(true);
    expect(targets.cli?.output_path.endsWith('/sdk')).toBe(true);
  });

  it('reports notWritten for a cli driver whose dependency go refuses the fixture (M10 task 819)', async () => {
    const loaded = createLoadedScenario('smoke', 'basic');
    loaded.scenario.targetExceptions = [
      { target: 'go', kind: TargetExceptionKind.notWritten, owner: 'F23', reason: 'not pinned' },
    ];
    const { parts } = createParts([cliDriver, goDriver]);
    const toRefusal = (target: string): IDiagnostic => ({
      code: 'Unsupported/NotYetWritten',
      severity: DiagnosticSeverity.error,
      message: 'the shape is written in a later milestone',
      location: { spec: null, config: null, surface: null },
      target,
      fix: null,
    });

    const report = await new ConformanceRunnerService({
      ...parts,
      loadScenarios: (): Promise<ILoadedScenario[]> => Promise.resolve([loaded]),
      buildWithModel: (): ReturnType<IConformanceRunnerParts['buildWithModel']> =>
        Promise.resolve({
          outcome: {
            ...passingOutcome,
            isFailing: true,
            failedTargets: ['go', 'cli'],
            diagnostics: [toRefusal('go'), toRefusal('cli')],
          },
          model,
        }),
    }).run({ ...request, scenarioPatterns: ['*'], target: 'cli' });

    expect(report.results.map(({ outcome }) => outcome)).toEqual([ScenarioOutcomeKind.notWritten]);
    expect(report.isFailing).toBe(false);
  });

  it.each([
    ['mcp_server itself, whose server is not finished, builds', 'mcp_server', true],
    ['any other key fails the fixture', 'browser', false],
  ])('a NotYetHonoured error on %s (M9 task 762)', async (_, option, isBuilt) => {
    const { parts } = createParts([mcpDriver]);
    const diagnostic: IDiagnostic = {
      code: 'Config/NotYetHonoured',
      severity: DiagnosticSeverity.error,
      message: 'not honoured yet',
      location: {
        spec: null,
        config: {
          file: 'stainlex.yml',
          line: 1,
          column: 1,
          keyPath: `targets.typescript.options.${option}`,
        },
        surface: null,
      },
      target: null,
      fix: null,
    };
    const outcome = { ...passingOutcome, isFailing: true, diagnostics: [diagnostic] };
    const run = new ConformanceRunnerService({
      ...parts,
      buildWithModel: (): ReturnType<IConformanceRunnerParts['buildWithModel']> =>
        Promise.resolve({ outcome, model }),
    }).run({ ...request, scenarioPatterns: ['*'], target: 'mcp' });

    await (isBuilt
      ? expect(run).resolves.toMatchObject({ isFailing: false })
      : expect(run).rejects.toBeInstanceOf(ConformanceFixtureBuildException));
  });

  it('refuses an unknown dependency variant', async () => {
    const goWithoutV2: IConformanceDriver = {
      ...goDriver,
      buildVariants: singleConformanceBuildVariants,
    };
    const { parts, staged } = createParts([cliDriver, goWithoutV2]);

    const failing = new ConformanceRunnerService(parts).run({ ...request, target: 'cli' });

    await expect(failing).rejects.toBeInstanceOf(ConformanceBuildVariantUnknownException);
    expect(staged).toHaveLength(0);
  });
});
