import type { IConfigModule } from '@stainlex/config';
import type { IDiagnosticsModule } from '@stainlex/diagnostics';
import type { ImportPipelineService } from '@stainlex/migrate';

import type { BuildService } from '../services/build.service.js';
import type { StainlessProjectService } from '../services/stainless-project.service.js';
import type { WorkspaceRelativePathService } from '../services/workspace-relative-path.service.js';

/**
 * The collaborators of `InitImportService`.
 */
export interface IInitImportParts {
  /** Detects, plans, merges, guards and applies (M19 design §4.2). */
  importPipelineService: ImportPipelineService;
  /** Finds the project a `--config` naming a Stainless config asks to import. */
  stainlessProjectService: StainlessProjectService;
  /** The config loader and validation the planned config is checked with. */
  configModule: IConfigModule;
  /** The collector and the `--fail-on` policy. */
  diagnosticsModule: IDiagnosticsModule;
  /** Runs the diagnostic pass over the written config. */
  buildService: BuildService;
  /** Makes the import's findings' paths relative to the start directory. */
  workspaceRelativePathService: WorkspaceRelativePathService;
}
