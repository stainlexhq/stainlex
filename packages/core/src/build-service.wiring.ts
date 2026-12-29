import type { IBuildParts } from './interfaces/i-build-parts.js';
import type { IBuildSourceParts } from './interfaces/i-build-source-parts.js';
import { BuildInputService } from './services/build-input.service.js';
import { BuildOutcomeService } from './services/build-outcome.service.js';
import { BuildSourceService } from './services/build-source.service.js';
import { BuildService } from './services/build.service.js';
import type { WorkspaceRelativePathService } from './services/workspace-relative-path.service.js';

/**
 * Wires the pipeline runner and the source stages it runs first.
 *
 * @param sourceParts - the config and openapi modules and the version.
 * @param buildParts - the collector factory, the SDK-model builder, the target builds and the
 *   integration over them (`build --integrate`).
 * @param workspaceRelativePathService - builds each run's path scope; shared with the workspace
 *   commands.
 * @param targets - the shipped targets, and the type names each reserves in its own idiom.
 * @returns the build service.
 */
export function createBuildService(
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
  targets: Pick<IBuildSourceParts, 'shippedTargets' | 'reservedTypeNamesByTarget'>,
): BuildService {
  const buildInputService = new BuildInputService();
  return new BuildService({
    ...buildParts,
    referenceResolverService: sourceParts.openapiModule.referenceResolverService,
    buildSourceService: new BuildSourceService({
      ...sourceParts,
      ...targets,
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
