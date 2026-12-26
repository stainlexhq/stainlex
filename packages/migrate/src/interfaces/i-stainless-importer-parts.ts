import type { NewTargetSetupService } from '../services/new-target-setup.service.js';
import type { StainlessFileScanService } from '@stainlex/config';

import type { StainlessConfigDerivationService } from '../services/stainless-config-derivation.service.js';
import type { StainlessImportChecklistService } from '../services/stainless-import-checklist.service.js';
import type { StainlessImportSourceService } from '../services/stainless-import-source.service.js';
import type { StainlessWorkspaceRewriteService } from '../services/stainless-workspace-rewrite.service.js';

/**
 * The collaborators of the Stainless importer (M19 design appendix §5.2).
 */
export interface IStainlessImporterParts {
  /** Finds the stainlex file a Stainless config was already moved to. */
  stainlessFileScanService: StainlessFileScanService;
  /** Finds and reads the Stainless files. */
  stainlessImportSourceService: StainlessImportSourceService;
  /** Derives each config's stainlex name and text. */
  stainlessConfigDerivationService: StainlessConfigDerivationService;
  /** Plans `.stainlex/workspace.json`. */
  stainlessWorkspaceRewriteService: StainlessWorkspaceRewriteService;
  /** Skips a CLI that cannot be built, and finds the new targets with no output path (R92). */
  newTargetSetupService: NewTargetSetupService;
  /** Lists the steps left to the user. */
  stainlessImportChecklistService: StainlessImportChecklistService;
}
