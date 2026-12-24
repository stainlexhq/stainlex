import type { ITransformConfig } from '@stainlex/config';

/**
 * What `ImportSpecGuessService` guesses a config from (M19 design §4.2 step 3).
 */
export interface IImportSpecGuessRequest {
  /** The spec the source names, absolute and POSIX. */
  specPath: string;
  /** The organization to write: `--org`, else the source's own, else `null` for the spec's `info.title`. */
  organizationName: string | null;
  /** The targets the source enables, by stainlex name, in order; each gets its newest edition. */
  targets: readonly string[];
  /** The source's `openapi.transforms`, applied before the guess, so the guess sees the spec the build will. */
  transforms: readonly ITransformConfig[];
}
