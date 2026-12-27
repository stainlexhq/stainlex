import type { IJsonObject } from '@stainlex/config';

import type { IFernProject } from './i-fern-project.js';

/**
 * What `FernConfigFragmentService` maps to config keys (M19 task 1517).
 */
export interface IFernFragmentRequest {
  /** The project read from the Fern config files. */
  project: IFernProject;
  /** The `openapi.transforms` the overrides and overlays became, in order. */
  transforms: readonly IJsonObject[];
  /** The `.fernignore` paths of each target's SDK repository, by stainlex target name. */
  keepFilesByTarget: ReadonlyMap<string, readonly string[]>;
}
