import type { IDiagnosticsModule } from '@stainlex/diagnostics';
import type { IOpenapiModule } from '@stainlex/openapi';
import type { IMigrateModule } from '@stainlex/migrate';
import type { ExtensionScanService } from '@stainlex/sdk-model';

import type { BuildService } from '../services/build.service.js';
import type { InitImportService } from '../services/init-import.service.js';
import type { StainlessProjectService } from '../services/stainless-project.service.js';
import type { PlannedProjectService } from '../services/planned-project.service.js';
import type { WorkspaceRelativePathService } from '../services/workspace-relative-path.service.js';

/**
 * The collaborators of `MigrateCommandService`, grouped so the constructor stays within the
 * parameter cap.
 */
export interface IMigrateParts {
  /** Runs the source stages. */
  buildService: BuildService;
  /** The classification and the report writers. */
  migrateModule: IMigrateModule;
  /** The input hashes of the config and the spec. */
  openapiModule: IOpenapiModule;
  /** The collector factory the classification reports its edition findings to. */
  diagnosticsModule: IDiagnosticsModule;
  /** Lists the extensions the spec uses. */
  extensionScanService: ExtensionScanService;
  /** Plans the import, and applies it under `--write`, through the pipeline `init` uses. */
  initImportService: InitImportService;
  /** Finds a Stainless project outside the start directory. */
  stainlessProjectService: StainlessProjectService;
  /** Describes a previewed foreign import, so it can be linted before it is written. */
  plannedProjectService: PlannedProjectService;
  /** Makes the workspace's paths relative to its root. */
  workspaceRelativePathService: WorkspaceRelativePathService;
}
