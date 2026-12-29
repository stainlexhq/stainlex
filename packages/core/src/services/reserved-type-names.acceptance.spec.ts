import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { scenariosDirectory } from '@stainlex/conformance';
import { createDiagnosticsModule, FailOnThreshold } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { SdkModelBuilderService } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { BuildStage } from '../enums/build-stage.enum.js';
import type { IBuildRequest } from '../interfaces/i-build-request.js';
import { BuildInputService } from './build-input.service.js';
import { BuildSourceService } from './build-source.service.js';
import { WorkspaceRelativePathService } from './workspace-relative-path.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** Raised by the spied SDK-model build, which stops the run once it has seen its source. */
const sourceSeen = new Error('the SDK model source was captured');

/**
 * The reserved type names the SDK model is built against (D46), through the real composition root:
 * core takes them from the writers it will generate and hands the same set to `lint` and `build`.
 */
describe('the reserved type names core passes to the SDK model', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-reserved-names-'));
  const seenNames: Array<readonly string[]> = [];

  afterEach(() => {
    vi.restoreAllMocks();
    seenNames.length = 0;
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Stops the next SDK-model build, recording the reserved names of its source.
   */
  function captureReservedNames(): void {
    vi.spyOn(SdkModelBuilderService.prototype, 'build').mockImplementation((source) => {
      seenNames.push(source.reservedTypeNames);
      throw sourceSeen;
    });
  }

  /**
   * Copies the acme fixture to a fresh directory.
   *
   * @param name - the directory's name under the temporary root.
   * @returns a request for the copy.
   */
  function prepareFixture(name: string): IBuildRequest {
    const directory = join(temporaryRoot, name);
    cpSync(fixtureDirectory, directory, { recursive: true });
    return {
      startDirectory: directory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.error,
      isTestStepSkipped: false,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    };
  }

  it('gives lint and build the TypeScript writer reserved names', async () => {
    captureReservedNames();

    await expect(core.lint(prepareFixture('lint'))).rejects.toBe(sourceSeen);
    await expect(core.build(prepareFixture('build'))).rejects.toBe(sourceSeen);

    const writerNames = ['Array', 'Errors', 'JSONLDecoder', 'Record', 'Stream'];
    expect(seenNames).toEqual([writerNames, writerNames]);
  });
});

describe('BuildSourceService reserved type names', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-reserved-union-'));
  const buildSourceService = new BuildSourceService({
    configModule: createConfigModule(yamlSourceService),
    openapiModule: createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    workspaceRelativePathService: new WorkspaceRelativePathService(),
    buildInputService: new BuildInputService(),
    generatorVersion: '0.0.0-test',
    shippedTargets: ['typescript', 'python'],
    reservedTypeNamesByTarget: new Map([
      ['typescript', ['Array', 'Record']],
      ['python', ['dict', 'Array']],
    ]),
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Loads the acme fixture with extra target lines and reads the SDK model source's reserved names.
   *
   * @param name - the copy's directory name.
   * @param targetLines - YAML replacing the fixture's `targets:` block.
   * @returns the reserved names the source carries.
   */
  async function loadReservedNames(name: string, targetLines: string): Promise<readonly string[]> {
    const directory = join(temporaryRoot, name);
    cpSync(fixtureDirectory, directory, { recursive: true });
    const configPath = join(directory, 'stainlex.yml');
    const config = readFileSync(configPath, 'utf8');
    writeFileSync(configPath, config.replace(/targets:[\s\S]*$/, targetLines));
    const run = {
      collector: createDiagnosticsModule().createCollector(),
      suppressionRules: [],
      lastStage: BuildStage.buildSdkModel,
      pathScope: new WorkspaceRelativePathService().createStartScope(directory),
      inputPaths: [],
      configPath: null,
      areInputPathsComplete: false,
      loaded: null,
      model: null,
      skippedMembers: [],
      unusedBrokenReferences: [],
    };
    const sources = await buildSourceService.loadSources(
      {
        startDirectory: directory,
        configOverride: null,
        specOverrides: [],
        isVerbose: false,
        allowRemoteRefs: false,
      },
      run,
    );
    return sources?.modelSource.reservedTypeNames ?? [];
  }

  it('takes the sorted union, without repeats, over every generated target', async () => {
    const names = await loadReservedNames(
      'union',
      'targets:\n  typescript: { package_name: acme }\n  python: { package_name: acme }\n',
    );

    expect(names).toEqual(['Array', 'Record', 'dict']);
  });

  it('leaves out the names of a target with skip: true', async () => {
    const names = await loadReservedNames(
      'skipped',
      'targets:\n  typescript: { skip: true }\n  python: { package_name: acme }\n',
    );

    expect(names).toEqual(['Array', 'dict']);
  });
});

describe('the reserved type names a conformance run passes to the SDK model', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-reserved-conformance-'));
  const pythonFixture = fileURLToPath(
    new URL('../../../../test/fixtures/target-python/client-core/', import.meta.url),
  );
  const seenNames: Array<readonly string[]> = [];

  afterEach(() => {
    vi.restoreAllMocks();
    seenNames.length = 0;
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Runs one conformance target over a fixture that enables TypeScript and Python, stopping at the
   * SDK model, and returns the reserved names the model was built against.
   */
  async function loadConformanceNames(target: string): Promise<readonly string[]> {
    const root = join(temporaryRoot, target);
    const fixtureDirectory = join(root, 'fixtures', 'client-core-static');
    cpSync(pythonFixture, fixtureDirectory, { recursive: true });
    const configPath = join(fixtureDirectory, 'stainless.yml');
    writeFileSync(
      configPath,
      readFileSync(configPath, 'utf8').replace(
        'targets:\n',
        'targets:\n  typescript: { package_name: acme }\n',
      ),
    );
    cpSync(
      join(scenariosDirectory, 'client', 'f10-acceptance-1-a.yml'),
      join(root, 'scenarios', 'client', 'f10-acceptance-1-a.yml'),
    );
    vi.spyOn(SdkModelBuilderService.prototype, 'build').mockImplementation((source) => {
      seenNames.push(source.reservedTypeNames);
      throw sourceSeen;
    });
    const core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
      conformanceDirectories: {
        scenariosDirectory: join(root, 'scenarios'),
        fixturesDirectory: join(root, 'fixtures'),
        builtFixturesDirectory: join(root, '.fixtures'),
      },
    });
    await expect(
      core.runConformance({
        target,
        scenarioPatterns: null,
        runtime: null,
        isIsolated: false,
        buildVariant: null,
      }),
    ).rejects.toBe(sourceSeen);
    return seenNames[0] ?? [];
  }

  it('reserves only the TypeScript names in a TypeScript run, as build does', async () => {
    expect(await loadConformanceNames('typescript')).toEqual([
      'Array',
      'Errors',
      'JSONLDecoder',
      'Record',
      'Stream',
    ]);
  });

  it('reserves only the Python names in a Python run', async () => {
    expect(await loadConformanceNames('python')).toEqual(['False', 'None', 'True']);
  });
});
