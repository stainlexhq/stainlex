import type { IConfigImporter } from '../ports/config-importer.port.js';
import type { ImportDetectionService } from '../services/import-detection.service.js';

/**
 * The importer framework's services (M19 design §4), part of the migrate module.
 */
export interface IImportServices {
  /**
   * The registered config importers, one per import source (M19 design §4.1). Empty until the
   * adapters land (tasks 1515–1521); a new source is one line in `createImportServices`.
   */
  configImporters: readonly IConfigImporter[];
  /** Detects the one import source `init` and `migrate` import from (M19 design §3.1). */
  importDetectionService: ImportDetectionService;
}
