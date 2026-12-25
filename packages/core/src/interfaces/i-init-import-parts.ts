import type { IConfigModule, StainlessFileScanService } from '@stainlex/config';
import type { IDiagnosticsModule } from '@stainlex/diagnostics';
import type { ImportPipelineService } from '@stainlex/migrate';

import type { BuildService } from '../services/build.service.js';
import type { WorkspaceRelativePathService } from '../services/workspace-relative-path.service.js';

/**
 * The collaborators of `InitImportService`.
 */
export interface IInitImportParts {
  /** Detects, plans, merges, guards and applies (M19 design §4.2). */
  importPipelineService: ImportPipelineService;
  /** Tells which `--config` names a Stainless config, and the project it belongs to. */
  stainlessFileScanService: StainlessFileScanService;
  /** The config loader and validation the planned config is checked with. */
  configModule: IConfigModule;
  /** The collector and the `--fail-on` policy. */
  diagnosticsModule: IDiagnosticsModule;
  /** Runs the diagnostic pass over the written config. */
  buildService: BuildService;
  /** Makes the import's findings' paths relative to the start directory. */
  workspaceRelativePathService: WorkspaceRelativePathService;
}
