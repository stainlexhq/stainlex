import { createArtefactsModule, ReadmeBlockUnitService } from '@stainlex/artefacts';
import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import { createMockServerModule } from '@stainlex/mock-server';
import { SpecPointerService } from '@stainlex/openapi';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createGoModule } from '@stainlex/target-go';
import { TargetWriterRegistryService } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import { externalToolchains } from '../constants/external-toolchains.constant.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { SnippetCheckService } from './snippet-check.service.js';
import { TargetCheckService } from './target-check.service.js';
import { ToolchainService } from './toolchain.service.js';
import { refuseDependencyOutputPath } from './refuse-dependency-output-path.function.js';
import { createUnusedCheckWorkspaceService } from './check-workspace.spec-support.js';
import { createUnusedProjectCheckService } from './project-check.spec-support.js';

describe('TargetCheckService when the check toolchain is not found (H-17 (a))', () => {
  it('runs nothing, raises one Toolchain/NotFound Warning and reports the target as not checked', async () => {
    const { goWriter } = createGoModule(new ModelNamingService());
    const processes = new ChildProcessService(new EnvService(), 1_000);
    const runner = new CheckCommandRunnerService(
      new TargetWriterRegistryService([goWriter]),
      processes,
      {
        resolve: (): string => {
          throw new ToolchainNotFoundException(externalToolchains.go);
        },
      },
      1_000,
    );
    const service = new TargetCheckService({
      checkWorkspaceService: createUnusedCheckWorkspaceService(),
      projectCheckService: createUnusedProjectCheckService(),
      checkCommandRunnerService: runner,
      readmeBlockCheckService: new ReadmeBlockCheckService(
        new ReadmeBlockUnitService(),
        processes,
        runner,
        1_000,
      ),
      snippetCheckService: new SnippetCheckService(runner),
      mockServer: createMockServerModule(processes).mockServer,
      pythonCheckEnvironmentService: new PythonCheckEnvironmentService({
        processRunner: processes,
        toolchainService: new ToolchainService(new EnvService()),
        cacheDirectory: 'unused',
        timeoutMs: 1_000,
        listener: silentCheckEnvironmentListener,
      }),
    });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    const result = await service.check(
      {
        selectedTarget: {
          writer: goWriter,
          artefactsModule: createArtefactsModule(
            goWriter.languageProfile,
            new SpecPointerService(),
          ),
          registryPublishers: [],
          outputPath: 'unused',
        },
        model: await buildAcmeSdkModel(),
        sdkPath: 'unused',
        mockSpecPath: 'unused',
        readmeContent: null,
        isTestStepSkipped: false,
        isOffline: false,
        resolveDependencyOutputPath: refuseDependencyOutputPath,
      },
      collector,
    );

    expect(result).toEqual({
      outcome: TargetCheckOutcome.notChecked,
      uncheckedReason: 'Go was not found',
    });
    expect(collector.list()).toHaveLength(1);
    expect(collector.list()[0]).toMatchObject({
      code: 'Toolchain/NotFound',
      severity: DiagnosticSeverity.warning,
      target: 'go',
    });
  });
});
