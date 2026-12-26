import { createDiagnosticsModule } from '@stainlex/diagnostics';
import { GitRepositoryService } from '@stainlex/repo';
import { SdkModelDiffService } from '@stainlex/sdk-model';
import {
  BaselineCompileCheckService,
  BreakingClassifierService,
  GoCompatibilityRules,
  GoSurfaceReader,
  type IScratchConfigBuilder,
  goBaselineCheckCommands,
  PythonCompatibilityRules,
  PythonSurfaceReader,
  pythonBaselineCheckCommands,
  SurfaceDiffService,
  TypeScriptCompatibilityRules,
  TypeScriptSurfaceReader,
} from '@stainlex/surface';
import { type IToolCommand, TargetCheckStep } from '@stainlex/writer-kit';

import { baselineCheckOutputLimitChars } from './constants/baseline-check-output-limit.constant.js';
import { checkCommandTimeoutMs } from './constants/check-command-timeout.constant.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import type { IWriterCheckWiring } from './interfaces/i-writer-check-wiring.js';
import type { BuildService } from './services/build.service.js';
import type { ChildProcessService } from './services/child-process.service.js';
import { DiffSideBuildService } from './services/diff-side-build.service.js';
import { DiffSurfaceService } from './services/diff-surface.service.js';
import { DiffService } from './services/diff.service.js';
import { EnvService } from './services/env.service.js';
import type { PythonCheckEnvironmentService } from './services/python-check-environment.service.js';
import { ToolchainService } from './services/toolchain.service.js';
import { listSdkCheckCommands } from './services/list-sdk-check-commands.function.js';
import { WorkspaceRelativePathService } from './services/workspace-relative-path.service.js';
import { createConfigBuilder } from './writer-check.wiring.js';

/**
 * What the composition root hands the diff wiring: the services it shares with the rest of the
 * pipeline.
 */
export interface IDiffWiring extends IWriterCheckWiring {
  /** Builds each side of the diff. */
  buildService: BuildService;
  /** Prepares the Python check environment the baseline check's pyright runs on. */
  pythonCheckEnvironmentService: PythonCheckEnvironmentService;
  /** Runs git, the readers' programs and the check commands, so `stop` and `kill` reach them. */
  childProcessService: ChildProcessService;
}

/**
 * Binds `diff`: the side builds, the TypeScript, Python and Go readers and rules, the baseline
 * compile check and the SDK-model diff, with git and every reader program run through the one
 * child-process service (no other spawn path).
 *
 * @param wiring - the shared build, child-process, check-runner and writer services; the toolchain, the
 *   diagnostics module and the path service are stateless and made here.
 * @returns the pipeline method.
 * @remarks
 * - A target's check commands are its writer's lint step; Python and Go, whose baseline check parses
 *   its own output format, use the commands the surface package declares. Those win over a writer's.
 */
export function createDiffMethod(wiring: IDiffWiring): Pick<IStainlexCore, 'diff'> {
  const { childProcessService } = wiring;
  const toolchain = new ToolchainService(new EnvService());
  const git = new GitRepositoryService(childProcessService, 'git');
  const baselineCheckCommands = new Map<string, readonly IToolCommand[]>([
    ['python', pythonBaselineCheckCommands],
    ['go', goBaselineCheckCommands],
  ]);
  const workspaceRelativePathService = new WorkspaceRelativePathService();
  const diffService = new DiffService({
    diffSideBuildService: new DiffSideBuildService(
      wiring.buildService,
      git,
      workspaceRelativePathService,
    ),
    diffSurfaceService: new DiffSurfaceService({
      readers: [
        new TypeScriptSurfaceReader(),
        new PythonSurfaceReader(toolchain, childProcessService),
        new GoSurfaceReader(toolchain, childProcessService),
      ],
      breakingClassifierService: new BreakingClassifierService(new SurfaceDiffService(), [
        new TypeScriptCompatibilityRules(),
        new PythonCompatibilityRules(),
        new GoCompatibilityRules(),
      ]),
      baselineCompileCheckService: new BaselineCompileCheckService(
        git,
        childProcessService,
        toolchain,
        { timeoutMs: checkCommandTimeoutMs, outputLimitChars: baselineCheckOutputLimitChars },
      ),
      resolveCheckCommands: (target, model): readonly IToolCommand[] => {
        const writer = wiring.writers.find((candidate) => candidate.target === target);
        return (
          baselineCheckCommands.get(target) ??
          (writer === undefined ? [] : listSdkCheckCommands(writer, model, TargetCheckStep.lint))
        );
      },
      pythonCheckEnvironmentService: wiring.pythonCheckEnvironmentService,
      writers: wiring.writers,
      createConfigBuilder: (target, model): IScratchConfigBuilder | null =>
        createConfigBuilder(wiring, target, model),
    }),
    sdkModelDiffService: new SdkModelDiffService(),
    diagnosticsModule: createDiagnosticsModule(),
    workspaceRelativePathService,
  });
  return {
    diff: (request) =>
      request.isOffline === true
        ? childProcessService.runOffline(() => diffService.diff(request))
        : diffService.diff(request),
  };
}
