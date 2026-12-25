import type { ITransformConfig } from '@stainlex/config';

/**
 * What `ImportSpecGuessService` loads a spec from (M19 design §4.2 step 3).
 */
export interface IImportSpecLoadRequest {
  /** The spec the source names, absolute and POSIX. */
  specPath: string;
  /** The source's `openapi.transforms`, applied on load, so the spec is the one the build will read. */
  transforms: readonly ITransformConfig[];
}
