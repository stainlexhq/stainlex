import type { ImportedConfigMergeService } from '../services/imported-config-merge.service.js';
import type { ImportSpecGuessService } from '../services/import-spec-guess.service.js';

/**
 * The one spec-bootstrap guess and merge every foreign import fills its gaps from (M19 design §4.2
 * step 3), shared by the pipeline and the importers that merge for themselves.
 */
export interface IImportGuessServices {
  /** Loads a foreign source's spec and makes the F9 guess for it. */
  importSpecGuessService: ImportSpecGuessService;
  /** Lays the source's keys over the guess and prints `stainlex.yml`. */
  importedConfigMergeService: ImportedConfigMergeService;
}
