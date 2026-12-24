import type { IJsonObject } from '@stainlex/config';

import type { IImportSpecGuess } from './i-import-spec-guess.js';

/**
 * A Fern project's spec, loaded through its overrides and overlays (M19 task 1517).
 */
export interface IFernLoadedSpec {
  /** The loaded spec and the bootstrap guess for it. */
  loaded: IImportSpecGuess;
  /** The `openapi.transforms` the overrides and overlays became, in the order Fern applies them. */
  transforms: readonly IJsonObject[];
}
