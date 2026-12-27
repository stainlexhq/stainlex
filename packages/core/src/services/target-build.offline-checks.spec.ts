import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createArtefactsModule, ReadmeBlockUnitService } from '@stainlex/artefacts';
import { targetDependencies } from '@stainlex/config';
import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import { createMockServerModule } from '@stainlex/mock-server';
import { SpecPointerService } from '@stainlex/openapi';
import { ReleaseDoctorService } from '@stainlex/release';
import {
  createWriterKitModule,
  type IChildProcessOutcome,
  type IProcessRunner,
} from '@stainlex/writer-kit';
import { createSdkJsonModule } from '@stainlex/sdk-json';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createTestPythonModule,
  skeletonFixtureDirectory,
} from '../../../targets/python/src/services/python-fixture.spec-support.js';
import { buildFixtureModel } from '../../../targets/python/test/fixture-model.js';
import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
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

/** A process runner that fails the spec if anything is started: an offline build with a cold cache installs nothing. */
class RefusingProcessRunner implements IProcessRunner {
  run(): Promise<IChildProcessOutcome> {
    return Promise.reject(new Error('an offline build with a cold cache must start no process'));
  }
}

/**
 * `build --offline` with a cold check environment, through the build service (M18 task 1350, fix round 1, I-1): the
 * Python target fails with one `Toolchain/EnvironmentUnavailable` Error and its output path is not written.
 */
describe('TargetBuildService with --offline and a cold Python check environment', () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-offline-checks-'));
  const { pythonWriter } = createTestPythonModule();
  const processes = new ChildProcessService(new EnvService(), 1_000);
  const writerKitModule = createWriterKitModule([pythonWriter], { nextFloat: () => 0.5 });
  const cacheDirectory = join(root, 'cache');

  beforeEach(() => {
    vi.stubEnv('STAINLEX_CACHE_DIR', cacheDirectory);
    // Any executable file stands for uv: nothing is started.
    vi.stubEnv('STAINLEX_TOOLCHAIN_UV', process.execPath);
    vi.stubEnv('STAINLEX_TOOLCHAIN_PYRIGHT', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('fails the Python target with an EnvironmentUnavailable Error and writes nothing', async () => {
    const toolchainService = new ToolchainService(new EnvService());
    const checkCommandRunnerService = new CheckCommandRunnerService(
      writerKitModule.targetWriterRegistryService,
      processes,
      toolchainService,
      1_000,
    );
    const targetBuildService = new TargetBuildService({
      writerArtefacts: [
        {
          writer: pythonWriter,
          artefactsModule: createArtefactsModule(
            pythonWriter.languageProfile,
            new SpecPointerService(),
          ),
          registryPublishers: [],
        },
      ],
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
          processRunner: new RefusingProcessRunner(),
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
      targetFindingMapperService: new TargetFindingMapperService(new SpecPointerService()),
      releaseDoctorService: new ReleaseDoctorService(),
      dependencyTargetService: new DependencyTargetService(targetDependencies),
      shapeMemberService: new ShapeMemberService(),
      unsupportedSkipService: new UnsupportedSkipService(
        new ShapeMemberService(),
        new SkippedMemberCascadeService(new ShapeMemberService()),
        new SkippedReadmeExampleService(new ShapeMemberService()),
      ),
    });
    const acmeInputs = await buildAcmeTargetInputs();
    const outputPath = join(root, 'out', 'python');
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const outcome = await targetBuildService.buildTargets(
      {
        ...acmeInputs,
        model: await buildFixtureModel(skeletonFixtureDirectory, ['python']),
        enabledTargets: ['python'],
        configuredTargets: ['python'],
        blockedTargets: [],
        targetOutputPaths: [{ target: 'python', outputPath }],
        isTestStepSkipped: false,
        isOffline: true,
      },
      collector,
    );

    expect(outcome).toMatchObject({ writtenTargets: [], failedTargets: ['python'], error: null });
    expect(existsSync(outputPath)).toBe(false);
    expect(
      collector.list().filter(({ severity }) => severity === DiagnosticSeverity.error),
    ).toEqual([
      expect.objectContaining({ code: 'Toolchain/EnvironmentUnavailable', target: 'python' }),
    ]);
  }, 120_000);
});
