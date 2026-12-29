import { createBuildService } from './build-service.wiring.js';
import { shippedTargetTypeNames } from './constants/shipped-target-type-names.constant.js';
import type { IModelInspector } from './interfaces/i-model-inspector.js';
import type { ISharedParts } from './interfaces/i-shared-parts.js';

/**
 * Wires the build service with no target behind it, for the monitor: it reads the SDK model and the spec, never a
 * target's findings, so a daemon that runs `call` steps holds no target writer in memory.
 *
 * @param parts - the config, openapi and SDK-model services.
 * @returns the model inspector. It finds the model `lint` finds; only the findings of the target writers are missing.
 */
export function createModelInspector(parts: ISharedParts): IModelInspector {
  const refuse = (): Promise<never> =>
    Promise.reject(new Error('The model inspector writes no target.'));
  return createBuildService(
    parts,
    {
      diagnosticsModule: parts.diagnosticsModule,
      sdkModelBuilderService: parts.sdkModelBuilderService,
      targetBuildService: {
        reportUnwritableShapes: () => ({
          blockedTargets: [],
          targetModels: [],
          skippedMembers: [],
        }),
        buildTargets: refuse,
      },
      integrationService: { integrate: refuse },
    },
    parts.workspaceRelativePathService,
    {
      shippedTargets: [...shippedTargetTypeNames.keys()],
      reservedTypeNamesByTarget: shippedTargetTypeNames,
    },
  );
}
