import type { IConfigModule } from '@stainlex/config';
import type { IDiagnosticsModule } from '@stainlex/diagnostics';
import { GitRepositoryService } from '@stainlex/repo';

import { createDiffMethod, type IDiffWiring } from './diff.wiring.js';
import { watchDebounceMs } from './constants/watch-debounce.constant.js';
import { createNodeFileWatcher } from './file-watcher.wiring.js';
import type { IBuildPipeline } from './interfaces/i-build-pipeline.js';
import type { IBuildRequest } from './interfaces/i-build-request.js';
import type { IPreviewOutcome } from './interfaces/i-preview-outcome.js';
import type { IPreviewRequest } from './interfaces/i-preview-request.js';
import type { IPipelineParts } from './interfaces/i-pipeline-parts.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import { DiagnosticsDeltaService } from './services/diagnostics-delta.service.js';
import { LintWatchService } from './services/lint-watch.service.js';
import { PreviewBaseService } from './services/preview-base.service.js';
import { PreviewService } from './services/preview.service.js';

/**
 * Binds `diff`, and `preview` and `watchPreview` over it.
 *
 * @param pipelineParts - the child-process service, the config module and the diagnostics module.
 * @param buildPipeline - the build the diff runs, the check runner that finds the installed packages the
 *   baseline check needs, and the Python check environment its pyright runs on.
 * @param writers - the registered target writers.
 * @returns the three pipeline methods.
 */
export function createDiffAndPreviewMethods(
  pipelineParts: IPipelineParts,
  buildPipeline: IBuildPipeline,
  writers: IDiffWiring['writers'],
): Pick<IStainlexCore, 'diff' | 'preview' | 'watchPreview'> {
  const { childProcessService, configModule, diagnosticsModule } = pipelineParts;
  const { buildService, checkCommandRunnerService, pythonCheckEnvironmentService } = buildPipeline;
  const diffMethod = createDiffMethod({
    buildService,
    childProcessService,
    checkCommandRunnerService,
    pythonCheckEnvironmentService,
    writers,
  });
  return {
    ...diffMethod,
    ...createPreviewMethods(childProcessService, configModule, diagnosticsModule, diffMethod.diff),
  };
}

/**
 * Binds `preview` to `PreviewService` and `watchPreview` to the lint watch's loop over it.
 *
 * @param childProcessService - the child-process service git runs through.
 * @param configModule - the config a preview reads its base from, and the files a `--watch` preview watches.
 * @param diagnosticsModule - the `--fail-on` policy and the diagnostic JSON ordering.
 * @param diff - the pipeline's `diff`, which a preview runs once per revision pair.
 * @returns the two pipeline methods.
 */
function createPreviewMethods(
  childProcessService: IPipelineParts['childProcessService'],
  configModule: IConfigModule,
  diagnosticsModule: IDiagnosticsModule,
  diff: IStainlexCore['diff'],
): Pick<IStainlexCore, 'preview' | 'watchPreview'> {
  const previewBaseService = new PreviewBaseService({
    git: new GitRepositoryService(childProcessService, 'git'),
    configModule,
    diagnosticsModule,
  });
  const previewService = new PreviewService({
    diff,
    resolveBase: (request: IPreviewRequest): Promise<string> =>
      previewBaseService.resolveBase(request),
    diagnosticsDeltaService: new DiagnosticsDeltaService(diagnosticsModule.diagnosticJsonService),
    failOnPolicyService: diagnosticsModule.failOnPolicyService,
  });
  return {
    preview: (request) => previewService.preview(request),
    watchPreview: (request, onOutcome, onFault, signal) =>
      new LintWatchService<IPreviewOutcome>({
        lint: async () => ({
          outcome: await previewService.preview(request),
          inputPaths: [],
          areInputPathsComplete: false,
        }),
        listCandidatePaths: (candidateRequest: IBuildRequest): string[] =>
          configModule.workspaceDiscoveryService.listCandidatePaths(candidateRequest),
        fileWatcher: createNodeFileWatcher(),
        debounceMs: watchDebounceMs,
      }).watch(request, onOutcome, onFault, signal),
  };
}
