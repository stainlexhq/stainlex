import type { IConfigModule } from '@stainlex/config';
import type { IOpenapiModule } from '@stainlex/openapi';

import type { BuildInputService } from '../services/build-input.service.js';
import type { WorkspaceRelativePathService } from '../services/workspace-relative-path.service.js';

/**
 * The collaborators of `BuildSourceService`, grouped so the constructor stays within the parameter
 * cap.
 */
export interface IBuildSourceParts {
  /** Discovery, loading, validation, editions and the unhonoured-key report. */
  configModule: IConfigModule;
  /** The spec loader. */
  openapiModule: IOpenapiModule;
  /** Builds the path scope of the workspace once it is discovered. */
  workspaceRelativePathService: WorkspaceRelativePathService;
  /** Records the files a run reads, for `lint --watch`. */
  buildInputService: BuildInputService;
  /** Stainlex's version, which a workspace's `generator_version` pin is checked against (F3). */
  generatorVersion: string;
  /** The targets stainlex can write, which set the severity of an unhonoured key (F2). */
  shippedTargets: readonly string[];
  /**
   * Each shipped writer's reserved type names (`ISdkTargetWriter.reservedTypeNames`), by target, so
   * the SDK model is built against those of the targets that will be generated (D46).
   */
  reservedTypeNamesByTarget: ReadonlyMap<string, readonly string[]>;
}
