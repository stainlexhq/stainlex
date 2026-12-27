import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createArtefactsModule, ReadmeBlockUnitService } from '@stainlex/artefacts';
import { targetDependencies } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createMockServerModule } from '@stainlex/mock-server';
import { SpecPointerService } from '@stainlex/openapi';
import { NpmRegistryPublisher, ReleaseDoctorService } from '@stainlex/release';
import {
  type ISdkModel,
  ModelNamingService,
  npmRegistry,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import { createTypescriptModule } from '@stainlex/target-typescript';
import {
  createWriterKitModule,
  type ISdkTargetWriter,
  TargetReleaseState,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';
import { createSdkJsonModule } from '@stainlex/sdk-json';
import { afterAll, beforeAll, describe, expect, it, type MockInstance, vi } from 'vitest';

import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import { createStubLanguageProfile } from '../../../writer-kit/src/services/language-profile.spec-support.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { IBuildSources } from '../interfaces/i-build-sources.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import type { ITargetsOutcome } from '../interfaces/i-targets-outcome.js';
import { buildAcmeTargetInputs } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { SnippetCheckService } from './snippet-check.service.js';
import { DependencyTargetService } from './dependency-target.service.js';
import { ShapeMemberService } from './shape-member.service.js';
import { SkippedMemberCascadeService } from './skipped-member-cascade.service.js';
import { SkippedReadmeExampleService } from './skipped-readme-example.service.js';
import { SdkJsonBuildService } from './sdk-json-build.service.js';
import { TargetBuildService } from './target-build.service.js';
import { TargetCheckService } from './target-check.service.js';
import { TargetFindingMapperService } from './target-finding-mapper.service.js';
import { ToolchainService } from './toolchain.service.js';
import { UnsupportedSkipService } from './unsupported-skip.service.js';
import { createUnusedCheckWorkspaceService } from './check-workspace.spec-support.js';
import { createUnusedProjectCheckService } from './project-check.spec-support.js';

/**
 * A second writer beside TypeScript: one source file, no checks, no README check, no package files.
 * It reads SDKJSON, as M20's docs target will, so the build hands it one (M8 task 720).
 */
const stubWriter: ISdkTargetWriter = {
  target: 'stub',
  releaseState: TargetReleaseState.shipped,
  reservedTypeNames: [],
  resolveCheckCommands: () => [],
  readmeCheckCommand: null,
  snippetCheckCommand: null,
  buildSnippetCheckFiles: () => [],
  ownedPaths: null,
  isSdkJsonNeeded: () => true,
  languageProfile: createStubLanguageProfile('stub'),
  inspect: () => ({ shapes: [], warnings: [] }),
  write: () => Promise.resolve([{ path: 'client.stub', content: 'stub\n' }]),
  buildCheckConfigFiles: () => [],
};

/**
 * Core builds and checks every target alike (M4 task 319): each writer's README, `api.md` and the
 * other artefacts come from its own language profile, and its package files from its own `write`.
 * The checks are spied on, so no toolchain runs.
 */
describe('TargetBuildService builds every target alike (M4 task 319)', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-every-target-'));
  const { typeScriptWriter, codeSnippetService } = createTypescriptModule(new ModelNamingService());
  const writers = [typeScriptWriter, stubWriter];
  const childProcessService = new ChildProcessService(new EnvService(), 1_000);
  const writerKitModule = createWriterKitModule(writers, { nextFloat: () => 0.5 });
  const checkCommandRunnerService = new CheckCommandRunnerService(
    writerKitModule.targetWriterRegistryService,
    childProcessService,
    new ToolchainService(new EnvService()),
    1_000,
  );
  const targetCheckService = new TargetCheckService({
    checkWorkspaceService: createUnusedCheckWorkspaceService(),
    projectCheckService: createUnusedProjectCheckService(),
    checkCommandRunnerService,
    readmeBlockCheckService: new ReadmeBlockCheckService(
      new ReadmeBlockUnitService(),
      childProcessService,
      checkCommandRunnerService,
      1_000,
    ),
    snippetCheckService: new SnippetCheckService(checkCommandRunnerService),
    mockServer: createMockServerModule(childProcessService).mockServer,
    pythonCheckEnvironmentService: new PythonCheckEnvironmentService({
      processRunner: childProcessService,
      toolchainService: new ToolchainService(new EnvService()),
      cacheDirectory: temporaryRoot,
      timeoutMs: 1_000,
      listener: silentCheckEnvironmentListener,
    }),
  });
  /** Every part but the writers, shared with the dependent-target build below. */
  const dependentBuildParts = {
    outputFileWriterService: writerKitModule.outputFileWriterService,
    targetCheckService,
    generatorVersion: '0.0.0-test',
    sdkJsonBuildService: new SdkJsonBuildService(
      createSdkJsonModule().sdkJsonService,
      [
        {
          language: 'typescript',
          codeSnippetService,
          languageProfile: typeScriptWriter.languageProfile,
        },
      ],
      new UnsupportedSkipService(
        new ShapeMemberService(),
        new SkippedMemberCascadeService(new ShapeMemberService()),
        new SkippedReadmeExampleService(new ShapeMemberService()),
      ),
    ),
    targetFindingMapperService: new TargetFindingMapperService(new SpecPointerService()),
    releaseDoctorService: new ReleaseDoctorService(),
    dependencyTargetService: new DependencyTargetService(targetDependencies),
    shapeMemberService: new ShapeMemberService(),
    unsupportedSkipService: new UnsupportedSkipService(
      new ShapeMemberService(),
      new SkippedMemberCascadeService(new ShapeMemberService()),
      new SkippedReadmeExampleService(new ShapeMemberService()),
    ),
  };
  const targetBuildService = new TargetBuildService({
    ...dependentBuildParts,
    writerArtefacts: writers.map((writer) => ({
      writer,
      artefactsModule: createArtefactsModule(writer.languageProfile, new SpecPointerService()),
      registryPublishers: writer === typeScriptWriter ? [new NpmRegistryPublisher()] : [],
    })),
  });
  let check: MockInstance<TargetCheckService['check']>;
  let typescriptWrite: MockInstance<ISdkTargetWriter['write']>;
  let stubWrite: MockInstance<ISdkTargetWriter['write']>;
  let outcome: ITargetsOutcome;
  let buildInputs: ITargetBuildInputs;
  let buildSources: IBuildSources;

  beforeAll(async () => {
    // Calls through: only records the sources the acme build's SDK-model stage passes.
    const reportUnwritableShapes = vi.spyOn(TargetBuildService.prototype, 'reportUnwritableShapes');
    const acmeInputs = await buildAcmeTargetInputs();
    const [, recordedSources] = reportUnwritableShapes.mock.calls[0] ?? [];
    if (recordedSources === undefined) {
      throw new Error('the acme build did not reach its SDK-model stage');
    }
    buildSources = recordedSources;
    reportUnwritableShapes.mockRestore();
    const inputs: ITargetBuildInputs = {
      ...acmeInputs,
      model: {
        ...acmeInputs.model,
        targetPackages: [
          ...acmeInputs.model.targetPackages.map((targetPackage) => ({
            ...targetPackage,
            registries: [
              {
                registry: npmRegistry,
                authMethod: RegistryAuthMethod.oidc,
                releaseEnvironment: null,
              },
            ],
          })),
          {
            target: 'stub',
            packageName: 'acme-stub',
            directory: '.',
            registries: [],
            releaseAssetPattern: null,
          },
        ],
      },
      enabledTargets: ['typescript', 'stub'],
      configuredTargets: ['typescript', 'stub'],
      blockedTargets: [],
      targetModels: [],
      targetOutputPaths: writers.map(({ target }) => ({
        target,
        outputPath: join(temporaryRoot, target),
      })),
    };
    buildInputs = inputs;
    typescriptWrite = vi.spyOn(typeScriptWriter, 'write');
    stubWrite = vi.spyOn(stubWriter, 'write');
    check = vi
      .spyOn(targetCheckService, 'check')
      .mockResolvedValue({ outcome: TargetCheckOutcome.passed, uncheckedReason: null });
    outcome = await targetBuildService.buildTargets(
      inputs,
      new DiagnosticCollector(diagnosticCatalogue),
    );
  });

  /** The run's sources with a config that enables the CLI and the Go SDK it is built on. */
  const toDependentSources = (): IBuildSources => {
    const { modelSource } = buildSources;
    const targets = { go: { package_name: 'acme' }, cli: {} };
    return {
      ...buildSources,
      enabledTargets: ['go', 'cli'],
      modelSource: { ...modelSource, config: { ...modelSource.config, targets } },
    };
  };

  afterAll(() => {
    vi.restoreAllMocks();
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /** Reads one written file of a target. */
  function readWritten(target: string, path: string): string {
    return readFileSync(join(temporaryRoot, target, path), 'utf8');
  }

  it('writes both targets, in registry order', () => {
    expect(outcome.error).toBeNull();
    expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(['typescript', 'stub']);
  });

  it('gives the stub writer a README naming its own package, an api.md and a .stats.yml', () => {
    expect(readWritten('stub', 'README.md')).toContain('acme-stub');
    expect(readWritten('stub', 'README.md')).not.toContain("from 'acme'");
    expect(existsSync(join(temporaryRoot, 'stub', 'api.md'))).toBe(true);
    expect(existsSync(join(temporaryRoot, 'stub', '.stats.yml'))).toBe(true);
    expect(readWritten('stub', 'client.stub')).toBe('stub\n');
  });

  it('writes no package files for the stub writer: they are each writer’s own, from its write', () => {
    expect(existsSync(join(temporaryRoot, 'stub', 'package.json'))).toBe(false);
    expect(existsSync(join(temporaryRoot, 'stub', 'tsconfig.json'))).toBe(false);
    expect(existsSync(join(temporaryRoot, 'typescript', 'package.json'))).toBe(true);
    expect(readWritten('typescript', 'README.md')).toContain("from 'acme'");
  });

  it('writes each registry publisher’s files with its own target only (F39, task 579)', () => {
    expect(readWritten('typescript', '.github/workflows/publish-npm.yml')).toContain(
      'name: Publish NPM',
    );
    expect(readWritten('typescript', 'bin/publish-npm')).toContain('publish --tag "$TAG"');
    expect(existsSync(join(temporaryRoot, 'stub', '.github/workflows/publish-npm.yml'))).toBe(
      false,
    );
    expect(existsSync(join(temporaryRoot, 'stub', 'bin/publish-npm'))).toBe(false);
  });

  it('hands SDKJSON only to the writer that needs it, built from the TypeScript target', () => {
    const stubContext = stubWrite.mock.calls[0]?.[1];
    expect(stubContext?.sdkJson?.docs.languages).toEqual(['typescript', 'http']);
    expect(stubContext?.sdkJson?.readme.typescript).toBe(readWritten('typescript', 'README.md'));
    expect(typescriptWrite.mock.calls[0]?.[1].sdkJson).toBeNull();
  });

  it('checks both targets the same way, each with its own README', () => {
    expect(check.mock.calls.map(([request]) => request.selectedTarget.writer.target)).toEqual([
      'typescript',
      'stub',
    ]);
    for (const [request] of check.mock.calls) {
      expect(request.readmeContent).toBe(
        readWritten(request.selectedTarget.writer.target, 'README.md'),
      );
    }
  });

  it('asks the stub writer for its check-only configs, and checks no README of a writer that declares no README check', async () => {
    const [, stubRequest] = check.mock.calls.map(([request]) => request);
    if (stubRequest === undefined) {
      throw new Error('the stub target was not checked');
    }
    const buildCheckConfigFiles = vi.spyOn(stubWriter, 'buildCheckConfigFiles');
    const readmeCheck = vi.spyOn(ReadmeBlockCheckService.prototype, 'check');
    check.mockRestore();

    const { outcome } = await targetCheckService.check(
      { ...stubRequest, sdkPath: join(temporaryRoot, 'stub') },
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(outcome).toBe(TargetCheckOutcome.passed);
    expect(buildCheckConfigFiles).toHaveBeenCalledTimes(1);
    expect(readmeCheck).not.toHaveBeenCalled();
  });

  it('writes a target whose toolchain is not found and says its checks did not run', async () => {
    vi.spyOn(targetCheckService, 'check').mockResolvedValueOnce({
      outcome: TargetCheckOutcome.notChecked,
      uncheckedReason: 'Go was not found',
    });
    const unchecked = await targetBuildService.buildTargets(
      buildInputs,
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(unchecked.error).toBeNull();
    expect(unchecked.writtenTargets.map(({ target }) => target)).toEqual(['typescript', 'stub']);
    expect(outcome.writtenTargets.map(({ hasCheckCommands }) => hasCheckCommands)).toEqual([
      true,
      false,
    ]);
    expect(unchecked.writtenTargets.map(({ hasCheckCommands }) => hasCheckCommands)).toEqual([
      false,
      false,
    ]);
    expect(unchecked.writtenTargets[0]?.uncheckedReason).toBe('Go was not found');
  });

  it('gives a dependent target its dependency’s skips before it inspects, and its releases when it writes (M8 task 733)', async () => {
    // An earlier test restores the check spy; this one runs no toolchain either.
    vi.spyOn(targetCheckService, 'check').mockResolvedValue({
      outcome: TargetCheckOutcome.passed,
      uncheckedReason: null,
    });
    const goStub: ISdkTargetWriter = { ...stubWriter, target: 'go' };
    const cliInspect = vi.fn<ISdkTargetWriter['inspect']>(() => ({ shapes: [], warnings: [] }));
    const cliWrite = vi.fn<ISdkTargetWriter['write']>(() => Promise.resolve([]));
    const cliStub: ISdkTargetWriter = {
      ...stubWriter,
      target: 'cli',
      inspect: cliInspect,
      write: cliWrite,
    };
    const dependentBuildService = new TargetBuildService({
      ...dependentBuildParts,
      writerArtefacts: [goStub, cliStub].map((writer) => ({
        writer,
        artefactsModule: null,
        registryPublishers: [],
      })),
    });
    const goSkippedModel = {
      ...buildInputs.model,
      resources: buildInputs.model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name === 'create' ? { ...method, excludedTargets: ['go'] } : method,
        ),
      })),
    };
    const isCliExcluded = (model: ISdkModel | undefined): boolean[] =>
      (model?.resources ?? []).flatMap(({ methods }) =>
        methods.map(({ excludedTargets }) => excludedTargets.includes('cli')),
      );

    const report = dependentBuildService.reportUnwritableShapes(
      goSkippedModel,
      toDependentSources(),
      new DiagnosticCollector(diagnosticCatalogue),
      false,
    );
    const cliModel = report.targetModels.find(({ target }) => target === 'cli')?.model;
    expect(isCliExcluded(cliInspect.mock.calls[0]?.[0])).toEqual([false, true]);
    expect(isCliExcluded(cliModel)).toEqual([false, true]);

    await dependentBuildService.buildTargets(
      {
        ...buildInputs,
        model: goSkippedModel,
        enabledTargets: ['go', 'cli'],
        targetModels: report.targetModels,
        targetOutputPaths: ['go', 'cli'].map((target) => ({
          target,
          outputPath: join(temporaryRoot, `dependent-${target}`),
        })),
      },
      new DiagnosticCollector(diagnosticCatalogue),
    );
    expect(isCliExcluded(cliWrite.mock.calls[0]?.[0])).toEqual([false, true]);
    expect(cliWrite.mock.calls[0]?.[1].dependencyReleases).toEqual(new Map());
  });

  it('does not build the CLI when the checks of its Go SDK fail, and says so (M10 task 835)', async () => {
    vi.spyOn(targetCheckService, 'check').mockResolvedValue({
      outcome: TargetCheckOutcome.failed,
      uncheckedReason: null,
    });
    const cliWrite = vi.fn<ISdkTargetWriter['write']>(() => Promise.resolve([]));
    const dependentBuildService = new TargetBuildService({
      ...dependentBuildParts,
      writerArtefacts: [
        { ...stubWriter, target: 'go' },
        { ...stubWriter, target: 'cli', write: cliWrite },
      ].map((writer) => ({ writer, artefactsModule: null, registryPublishers: [] })),
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const { error, failedTargets, writtenTargets } = await dependentBuildService.buildTargets(
      {
        ...buildInputs,
        enabledTargets: ['go', 'cli'],
        targetOutputPaths: ['go', 'cli'].map((target) => ({
          target,
          outputPath: join(temporaryRoot, `failed-${target}`),
        })),
      },
      collector,
    );

    expect({ error, failedTargets, writtenTargets }).toEqual({
      error: null,
      failedTargets: ['go', 'cli'],
      writtenTargets: [],
    });
    expect(cliWrite).not.toHaveBeenCalled();
    expect(collector.list()).toEqual([
      expect.objectContaining({
        code: 'Build/DependencyFailed',
        target: 'cli',
        message:
          'The cli target is not built, because the go target it is built on failed its checks.',
      }),
    ]);
  });

  it('blocks the CLI when the Go SDK it wraps is refused, and names the refusal (M10 task 812)', () => {
    const cliInspect = vi.fn<ISdkTargetWriter['inspect']>(() => ({ shapes: [], warnings: [] }));
    const goStub: ISdkTargetWriter = {
      ...stubWriter,
      target: 'go',
      inspect: () => ({
        shapes: [
          {
            kind: UnwritableShapeKind.notYetWritten,
            specPointer: null,
            configKeyPath: null,
            owner: 'F23',
            description: 'a client the Go SDK cannot write',
          },
        ],
        warnings: [],
      }),
    };
    const dependentBuildService = new TargetBuildService({
      ...dependentBuildParts,
      writerArtefacts: [goStub, { ...stubWriter, target: 'cli', inspect: cliInspect }].map(
        (writer) => ({ writer, artefactsModule: null, registryPublishers: [] }),
      ),
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const report = dependentBuildService.reportUnwritableShapes(
      buildInputs.model,
      toDependentSources(),
      collector,
      true,
    );

    expect(report.blockedTargets).toEqual(['go', 'cli']);
    expect(cliInspect).not.toHaveBeenCalled();
    const [goFinding, cliFinding, ...others] = collector.list();
    expect(others).toEqual([]);
    expect(cliFinding).toMatchObject({ code: 'Unsupported/NotYetWritten', target: 'cli' });
    expect(cliFinding?.message).toContain(
      'The cli target is not built, because the go target it is built on is not.',
    );
    expect(cliFinding?.message).toContain(goFinding?.message ?? 'no finding');
  });

  it('builds again over what the scripts of the SDK left, and over nothing else (R-L)', async () => {
    // An earlier test makes every check fail.
    vi.spyOn(targetCheckService, 'check').mockResolvedValue({
      outcome: TargetCheckOutcome.passed,
      uncheckedReason: null,
    });
    const sdkPath = join(temporaryRoot, 'typescript');
    const inputs = { ...buildInputs, enabledTargets: ['typescript'] };
    const rebuild = (): Promise<ITargetsOutcome> =>
      targetBuildService.buildTargets(inputs, new DiagnosticCollector(diagnosticCatalogue));
    mkdirSync(join(sdkPath, 'node_modules', 'zod'), { recursive: true });
    mkdirSync(join(sdkPath, 'dist'));
    writeFileSync(join(sdkPath, 'dist', 'index.js'), 'built');
    writeFileSync(join(sdkPath, '.prism.log'), 'listening');
    writeFileSync(join(sdkPath, 'pnpm-lock.yaml'), 'resolved');

    expect((await rebuild()).error).toBeNull();

    expect(existsSync(join(sdkPath, 'dist'))).toBe(false);
    expect(existsSync(join(sdkPath, 'package.json'))).toBe(true);
    expect(readFileSync(join(sdkPath, 'pnpm-lock.yaml'), 'utf8')).toBe('resolved');
    writeFileSync(join(sdkPath, 'mine.ts'), 'mine');
    expect((await rebuild()).error?.message).toMatch(/holds 'mine\.ts'/);
  });
});
