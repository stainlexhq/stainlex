import { targetDependencies } from '@stainlex/config';
import { isSdkTargetWriter, type ITargetWriter } from '@stainlex/writer-kit';

import type { IBuildParts } from './interfaces/i-build-parts.js';
import type { IBuildPipeline } from './interfaces/i-build-pipeline.js';
import type { IBuildSourceParts } from './interfaces/i-build-source-parts.js';
import type { IPipelineParts } from './interfaces/i-pipeline-parts.js';
import { BuildInputService } from './services/build-input.service.js';
import { BuildOutcomeService } from './services/build-outcome.service.js';
import { BuildSourceService } from './services/build-source.service.js';
import { BuildService } from './services/build.service.js';
import type { WorkspaceRelativePathService } from './services/workspace-relative-path.service.js';
import { createIntegrationService } from './integration.wiring.js';
import { createTargetBuildWiring } from './target-build.wiring.js';

/**
 * Wires one build pipeline over a set of writers (ruling ON-22): the check runner, the target
 * builds and the build service whose shipped targets they are.
 *
 * @param parts - what every pipeline shares.
 * @param writers - the writers this pipeline builds and treats as shipped: the shipped writers for
 *   `init`, `build`, `lint` and `watch`; for `conformance`, the run's target's writer alone, preview
 *   or not, so its driver runs against an SDK its writer built and the run reserves only its type
 *   names.
 * @returns the check runner, the target builds and the build service.
 */
export function createBuildPipeline(
  parts: IPipelineParts,
  writers: readonly ITargetWriter[],
): IBuildPipeline {
  const { configModule, openapiModule, generatorVersion } = parts;
  const targetBuildWiring = createTargetBuildWiring(
    writers,
    parts.writerKitModule,
    {
      generatorVersion,
      specPointerService: openapiModule.specPointerService,
      checkEnvironmentListener: parts.checkEnvironmentListener,
      clock: parts.clock,
      snippetSources: parts.snippetSources,
    },
    parts.childProcessService,
  );
  const buildService = createBuildService(
    { configModule, openapiModule, generatorVersion },
    {
      diagnosticsModule: parts.diagnosticsModule,
      sdkModelBuilderService: parts.sdkModelBuilderService,
      targetBuildService: targetBuildWiring.targetBuildService,
      integrationService: createIntegrationService({
        runner: parts.childProcessService,
        targetBuildService: targetBuildWiring.targetBuildService,
        shippedTargets: writers.map((writer) => writer.target),
        writers,
        checkCommandRunnerService: targetBuildWiring.checkCommandRunnerService,
        pythonCheckEnvironmentService: targetBuildWiring.pythonCheckEnvironmentService,
        generatorVersion,
      }),
    },
    parts.workspaceRelativePathService,
    writers,
  );
  return { ...targetBuildWiring, buildService };
}

/**
 * Wires one build pipeline per writer for `conformance`, so a run builds only its own target, preview
 * or not, and the targets it is built on (`targetDependencies`: the CLI's Go SDK, M8 task 728), and
 * reserves only those targets' type names (ruling ON-22).
 *
 * @param parts - what every pipeline shares.
 * @param writers - every registered writer.
 * @returns each writer's build service, by target.
 */
export function createConformanceBuildServices(
  parts: IPipelineParts,
  writers: readonly ITargetWriter[],
): ReadonlyMap<string, BuildService> {
  return new Map(
    writers.map((writer) => {
      const dependencies = targetDependencies.get(writer.target) ?? [];
      const pipelineWriters = writers.filter(
        (candidate) => candidate === writer || dependencies.includes(candidate.target),
      );
      return [writer.target, createBuildPipeline(parts, pipelineWriters).buildService];
    }),
  );
}

/**
 * Wires the pipeline runner and the source stages it runs first.
 *
 * @param sourceParts - the config and openapi modules and the version.
 * @param buildParts - the collector factory, the SDK-model builder, the target builds and the
 *   integration over them (`build --integrate`).
 * @param workspaceRelativePathService - builds each run's path scope; shared with the workspace
 *   commands.
 * @param writers - the registered writers: their targets are the shipped ones, and each reserves
 *   type names in its own idiom.
 * @returns the build service.
 */
function createBuildService(
  sourceParts: Omit<
    IBuildSourceParts,
    | 'workspaceRelativePathService'
    | 'buildInputService'
    | 'shippedTargets'
    | 'reservedTypeNamesByTarget'
  >,
  buildParts: Pick<
    IBuildParts,
    'diagnosticsModule' | 'sdkModelBuilderService' | 'targetBuildService' | 'integrationService'
  >,
  workspaceRelativePathService: WorkspaceRelativePathService,
  writers: readonly ITargetWriter[],
): BuildService {
  const buildInputService = new BuildInputService();
  return new BuildService({
    ...buildParts,
    referenceResolverService: sourceParts.openapiModule.referenceResolverService,
    buildSourceService: new BuildSourceService({
      ...sourceParts,
      shippedTargets: writers.map((writer) => writer.target),
      // A writer with no language profile declares no type names, so it reserves none.
      reservedTypeNamesByTarget: new Map(
        writers
          .filter(isSdkTargetWriter)
          .map((writer) => [writer.target, writer.reservedTypeNames]),
      ),
      workspaceRelativePathService,
      buildInputService,
    }),
    workspaceRelativePathService,
    buildOutcomeService: new BuildOutcomeService(
      buildParts.diagnosticsModule,
      workspaceRelativePathService,
    ),
    buildInputService,
  });
}
