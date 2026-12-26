import type { YamlSourceService } from '@stainlex/source-positions';

import type { IConfigImporter } from '../ports/config-importer.port.js';
import type { ImportDetectionService } from '../services/import-detection.service.js';
import type { ImportTargetCompletionService } from '../services/import-target-completion.service.js';
import type { NewTargetSetupService } from '../services/new-target-setup.service.js';
import type { SpecCodeSamplesService } from '../services/spec-code-samples.service.js';
import type { StainlessImportSourceService } from '../services/stainless-import-source.service.js';
import type { ImportPlanApplyService } from '../services/import-plan-apply.service.js';
import type { IImportGuessServices } from './i-import-guess-services.js';

/**
 * The collaborators of `ImportPipelineService` (M19 design §4.2).
 */
export interface IImportPipelineParts extends IImportGuessServices {
  /** The registered importers, one per source. */
  configImporters: readonly IConfigImporter[];
  /** Finds the one source to import (step 1). */
  importDetectionService: ImportDetectionService;
  /** Guards the working tree, then writes, moves and removes (step 6). */
  importPlanApplyService: ImportPlanApplyService;
  /** Settles the target values a foreign source never names, before the config is checked (step 4). */
  importTargetCompletionService: ImportTargetCompletionService;
  /** Skips a CLI that cannot be built, and adds the output paths a source does not name (R92). */
  newTargetSetupService: NewTargetSetupService;
  /** Looks for Stainless configs in the folders below, before `init` guesses a new config. */
  stainlessImportSourceService: StainlessImportSourceService;
  /** Converts the spec's hand-written `x-codeSamples` for a foreign source (user ruling N2). */
  specCodeSamplesService: SpecCodeSamplesService;
  /** Reads an importer's `configText` back into its keys. */
  yamlSourceService: YamlSourceService;
}
