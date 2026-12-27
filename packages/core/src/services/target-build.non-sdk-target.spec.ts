import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { ReadmeBlockUnitService } from '@stainlex/artefacts';
import { targetDependencies } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createMockServerModule } from '@stainlex/mock-server';
import { SpecPointerService } from '@stainlex/openapi';
import { ReleaseDoctorService } from '@stainlex/release';
import { createSdkJsonModule } from '@stainlex/sdk-json';
import {
  createWriterKitModule,
  isSdkTargetWriter,
  type ITargetWriter,
  TargetReleaseState,
} from '@stainlex/writer-kit';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import { buildAcmeTargetInputs } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { DependencyTargetService } from './dependency-target.service.js';
import { EnvService } from './env.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { SdkJsonBuildService } from './sdk-json-build.service.js';
import { ShapeMemberService } from './shape-member.service.js';
import { SkippedMemberCascadeService } from './skipped-member-cascade.service.js';
import { SkippedReadmeExampleService } from './skipped-readme-example.service.js';
import { SnippetCheckService } from './snippet-check.service.js';
import { TargetBuildService } from './target-build.service.js';
import { TargetCheckService } from './target-check.service.js';
import { TargetFindingMapperService } from './target-finding-mapper.service.js';
import { ToolchainService } from './toolchain.service.js';
import { UnsupportedSkipService } from './unsupported-skip.service.js';
import { createUnusedCheckWorkspaceService } from './check-workspace.spec-support.js';
import { createUnusedProjectCheckService } from './project-check.spec-support.js';

/**
 * A target with no language profile, as M20's docs site and OpenAPI document are: only the
 * `ITargetWriter` members of M8 task 734's split, and an owned prefix.
 */
const stubWriter: ITargetWriter = {
  target: 'stub',
  releaseState: TargetReleaseState.preview,
  resolveCheckCommands: () => [],
  ownedPaths: ['src/x/'],
  isSdkJsonNeeded: () => true,
  inspect: () => ({ shapes: [], warnings: [] }),
  write: () => Promise.resolve([{ path: 'src/x/page.txt', content: 'page\n' }]),
};

/**
 * Builds a target build service over one writer with no artefacts module, as
 * `target-build.wiring.ts` registers a writer that fails `isSdkTargetWriter`.
 *
 * @param writer - the only registered writer.
 * @param cacheDirectory - the check environment's cache directory.
 * @returns the service.
 */
function createNonSdkTargetBuildService(
  writer: ITargetWriter,
  cacheDirectory: string,
): TargetBuildService {
  const processes = new ChildProcessService(new EnvService(), 1_000);
  const writerKitModule = createWriterKitModule([writer], { nextFloat: () => 0.5 });
  const toolchainService = new ToolchainService(new EnvService());
  const checkCommandRunnerService = new CheckCommandRunnerService(
    writerKitModule.targetWriterRegistryService,
    processes,
    toolchainService,
    1_000,
  );
  return new TargetBuildService({
    writerArtefacts: [{ writer, artefactsModule: null, registryPublishers: [] }],
    outputFileWriterService: writerKitModule.outputFileWriterService,
    targetCheckService: new TargetCheckService({
      checkWorkspaceService: createUnusedCheckWorkspaceService(),
      projectCheckService: createUnusedProjectCheckService(),
      checkCommandRunnerService,
      readmeBlockCheckService: new ReadmeBlockCheckService(
        new ReadmeBlockUnitService(),
        processes,
        checkCommandRunnerService,
        1_000,
      ),
      snippetCheckService: new SnippetCheckService(checkCommandRunnerService),
      mockServer: createMockServerModule(processes).mockServer,
      pythonCheckEnvironmentService: new PythonCheckEnvironmentService({
        processRunner: processes,
        toolchainService,
        cacheDirectory,
        timeoutMs: 1_000,
        listener: silentCheckEnvironmentListener,
      }),
    }),
    generatorVersion: '0.0.0-test',
    sdkJsonBuildService: new SdkJsonBuildService(
      createSdkJsonModule().sdkJsonService,
      [],
      new UnsupportedSkipService(
        new ShapeMemberService(),
        new SkippedMemberCascadeService(new ShapeMemberService()),
        new SkippedReadmeExampleService(new ShapeMemberService()),
      ),
    ),
    dependencyTargetService: new DependencyTargetService(targetDependencies),
    targetFindingMapperService: new TargetFindingMapperService(new SpecPointerService()),
    releaseDoctorService: new ReleaseDoctorService(),
    shapeMemberService: new ShapeMemberService(),
    unsupportedSkipService: new UnsupportedSkipService(
      new ShapeMemberService(),
      new SkippedMemberCascadeService(new ShapeMemberService()),
      new SkippedReadmeExampleService(new ShapeMemberService()),
    ),
  });
}

/**
 * A target writer with no language profile goes through the build stage on M8 task 734's port
 * alone (M20 task 1544, S0): no artefact, no README, no mock spec.
 */
describe('TargetBuildService with a target writer that has no language profile', () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-non-sdk-target-'));

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('builds a writer with no language profile through build', async () => {
    const outputPath = join(root, 'out', 'stub');
    const targetBuildService = createNonSdkTargetBuildService(stubWriter, join(root, 'cache'));
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const acmeInputs = await buildAcmeTargetInputs();

    const outcome = await targetBuildService.buildTargets(
      {
        ...acmeInputs,
        enabledTargets: ['stub'],
        configuredTargets: ['stub'],
        blockedTargets: [],
        targetModels: [],
        targetOutputPaths: [{ target: 'stub', outputPath }],
        isTestStepSkipped: false,
      },
      collector,
    );

    expect(isSdkTargetWriter(stubWriter)).toBe(false);
    expect(outcome).toMatchObject({
      writtenTargets: [{ target: 'stub', outputPath, fileCount: 2, hasCheckCommands: false }],
      failedTargets: [],
      error: null,
    });
    expect(readFileSync(join(outputPath, 'src', 'x', 'page.txt'), 'utf8')).toBe('page\n');
    expect(
      ['README.md', 'api.md', 'LICENSE', '.stats.yml', 'scripts/mock-spec.json'].filter((path) =>
        existsSync(join(outputPath, path)),
      ),
    ).toEqual([]);
    expect(collector.list()).toEqual([]);
  });

  it('commits a target with owned paths first and checks it in place, keeping it when a check fails', async () => {
    const outputPath = join(root, 'out', 'owned');
    const pagePath = join(outputPath, 'src', 'x', 'page.txt');
    const checkedPaths: string[] = [];
    vi.spyOn(TargetCheckService.prototype, 'check').mockImplementation((request) => {
      checkedPaths.push(request.sdkPath);
      expect(existsSync(pagePath)).toBe(true);
      return Promise.resolve({ outcome: TargetCheckOutcome.failed, uncheckedReason: null });
    });
    const targetBuildService = createNonSdkTargetBuildService(stubWriter, join(root, 'cache'));
    const acmeInputs = await buildAcmeTargetInputs();

    const outcome = await targetBuildService.buildTargets(
      {
        ...acmeInputs,
        enabledTargets: ['stub'],
        configuredTargets: ['stub'],
        blockedTargets: [],
        targetModels: [],
        targetOutputPaths: [{ target: 'stub', outputPath }],
        isTestStepSkipped: false,
      },
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(checkedPaths).toEqual([resolve(outputPath)]);
    expect(outcome).toMatchObject({
      writtenTargets: [],
      failedTargets: ['stub'],
      writtenFailedTargets: [{ target: 'stub', outputPath, fileCount: 2, hasCheckCommands: false }],
      error: null,
    });
    expect(readFileSync(pagePath, 'utf8')).toBe('page\n');
  });

  it('names the owned paths and the scaffold files it wrote, for the generated commit', async () => {
    const outputPath = join(root, 'out', 'scaffolded');
    mkdirSync(outputPath, { recursive: true });
    writeFileSync(join(outputPath, 'site.config.ts'), 'mine\n');
    const scaffoldingWriter: ITargetWriter = {
      ...stubWriter,
      write: () =>
        Promise.resolve([
          { path: 'src/x/page.txt', content: 'page\n' },
          { path: 'tsconfig.json', content: '{}\n', scaffold: { presentWhenAnyOf: [] } },
          {
            path: 'site.config.mjs',
            content: 'generated\n',
            scaffold: { presentWhenAnyOf: ['site.config.ts'] },
          },
        ]),
    };
    const acmeInputs = await buildAcmeTargetInputs();

    const outcome = await createNonSdkTargetBuildService(
      scaffoldingWriter,
      join(root, 'cache'),
    ).buildTargets(
      {
        ...acmeInputs,
        enabledTargets: ['stub'],
        configuredTargets: ['stub'],
        blockedTargets: [],
        targetModels: [],
        targetOutputPaths: [{ target: 'stub', outputPath }],
        isTestStepSkipped: false,
      },
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(outcome.writtenTargets.map(({ ownedOutput }) => ownedOutput)).toEqual([
      {
        ownedPaths: ['src/x/'],
        scaffoldFiles: [
          { path: 'tsconfig.json', content: '{}\n', scaffold: { presentWhenAnyOf: [] } },
        ],
      },
    ]);
    expect(existsSync(join(outputPath, 'site.config.mjs'))).toBe(false);
  });

  it('warns of a scaffold file that an interrupted build may have left half written', async () => {
    const outputPath = join(root, 'out', 'half-written');
    mkdirSync(outputPath, { recursive: true });
    writeFileSync(join(outputPath, 'site.config.mjs'), 'export def');
    const scaffoldingWriter: ITargetWriter = {
      ...stubWriter,
      write: () =>
        Promise.resolve([
          { path: 'src/x/page.txt', content: 'page\n' },
          {
            path: 'site.config.mjs',
            content: 'export default {};\n',
            scaffold: { presentWhenAnyOf: [] },
          },
        ]),
    };
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    await createNonSdkTargetBuildService(scaffoldingWriter, join(root, 'cache')).buildTargets(
      {
        ...(await buildAcmeTargetInputs()),
        enabledTargets: ['stub'],
        configuredTargets: ['stub'],
        blockedTargets: [],
        targetModels: [],
        targetOutputPaths: [{ target: 'stub', outputPath }],
        isTestStepSkipped: false,
      },
      collector,
    );

    expect(collector.list()).toEqual([
      expect.objectContaining({
        code: 'Docs/ScaffoldKept',
        severity: 'warning',
        target: 'stub',
        message:
          "The stub target kept 'site.config.mjs', which holds only the start of what stainlex writes there: an interrupted build may have left it half written.",
        fix: 'If you did not write it, delete it and build again.',
      }),
    ]);
    expect(readFileSync(join(outputPath, 'site.config.mjs'), 'utf8')).toBe('export def');
  });
});
