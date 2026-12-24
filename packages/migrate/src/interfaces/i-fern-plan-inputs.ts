import type { IConfigFragment } from './i-config-fragment.js';
import type { IImportSpecGuess } from './i-import-spec-guess.js';

/**
 * What `FernConfigImporter` has worked out before it writes the plan (M19 task 1517).
 */
export interface IFernPlanInputs {
  /** The spec the plan names, absolute and POSIX. */
  specPath: string;
  /** Where `stainlex.yml` is written, absolute and POSIX. */
  configPath: string;
  /** Every key mapped from Fern: the annotations, then the config files. */
  fragments: readonly IConfigFragment[];
  /** The loaded spec and the bootstrap guess. */
  loaded: IImportSpecGuess;
}
