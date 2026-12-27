import type { IConfigModule } from '@stainlex/config';
import { createDocsModule } from '@stainlex/target-docs';
import { type ITargetWriter, NodeFileSystem } from '@stainlex/writer-kit';

import { createBuildPipeline } from './build-pipeline.wiring.js';
import { watchDebounceMs } from './constants/watch-debounce.constant.js';
import { createNodeFileWatcher } from './file-watcher.wiring.js';
import type { IPipelineParts } from './interfaces/i-pipeline-parts.js';
import type { IStainlexCore } from './interfaces/i-stainlex-core.js';
import { DocsServeService } from './services/docs-serve.service.js';
import { LintWatchService } from './services/lint-watch.service.js';

/**
 * Binds `serveDocs` (M20 task 1555): a build pipeline of its own, the lint watch's loop over it, and the one
 * child-process service.
 *
 * @param pipelineParts - what every pipeline shares.
 * @param shippedWriters - the writers `build` runs.
 * @returns the pipeline method.
 */
export function createDocsServeMethod(
  pipelineParts: IPipelineParts,
  shippedWriters: readonly ITargetWriter[],
): Pick<IStainlexCore, 'serveDocs'> {
  const { childProcessService } = pipelineParts;
  const configModule: IConfigModule = pipelineParts.configModule;
  return {
    serveDocs: (request, listener, signal): Promise<void> => {
      const { buildService } = createBuildPipeline(pipelineParts, shippedWriters);
      return new DocsServeService({
        build: (buildRequest) => buildService.buildCollectingInputs(buildRequest),
        createWatch: (run) =>
          new LintWatchService({
            lint: run,
            listCandidatePaths: (candidateRequest) =>
              configModule.workspaceDiscoveryService.listCandidatePaths(candidateRequest),
            fileWatcher: createNodeFileWatcher(),
            debounceMs: watchDebounceMs,
          }),
        processLauncher: childProcessService,
        explainMissingAstro: (sitePath) =>
          createDocsModule().docsInstallAdviceService.explainMissingAstro({
            projectPath: sitePath,
            fileSystem: new NodeFileSystem(),
          }),
      }).serve(request, listener, signal);
    },
  };
}
