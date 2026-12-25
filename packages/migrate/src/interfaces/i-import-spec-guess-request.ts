import type { IImportSpecLoadRequest } from './i-import-spec-load-request.js';

/**
 * What `ImportSpecGuessService` guesses a config from (M19 design §4.2 step 3).
 */
export interface IImportSpecGuessRequest extends IImportSpecLoadRequest {
  /** The organization to write: `--org`, else the source's own, else `null` for the spec's `info.title`. */
  organizationName: string | null;
  /** The targets the source enables, by stainlex name, in order; each gets its newest edition. */
  targets: readonly string[];
}
