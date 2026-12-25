import type { IConfigImporter } from '../ports/config-importer.port.js';
import type { ImportDetectionService } from '../services/import-detection.service.js';
import type { ImportPlanApplyService } from '../services/import-plan-apply.service.js';

/**
 * The importer framework's services (M19 design §4), part of the migrate module.
 */
export interface IImportServices {
  /**
   * The registered config importers, one per import source (M19 design §4.1): Stainless today,
   * the others as their adapters land (tasks 1517–1521); a new source is one line in
   * `createImportServices`.
   */
  configImporters: readonly IConfigImporter[];
  /** Detects the one import source `init` and `migrate` import from (M19 design §3.1). */
  importDetectionService: ImportDetectionService;
  /** Guards the working tree, then writes, moves and removes an import's files (M19 design §4.2 step 6). */
  importPlanApplyService: ImportPlanApplyService;
}
