import type { IInitEmitInput } from '@stainlex/bootstrap';

import type { IConfigFragment } from './i-config-fragment.js';

/**
 * What `ImportedConfigMergeService` lays together (M19 design §4.2 step 3): a source's mapped keys
 * and the F9 bootstrap guess for the same spec.
 */
export interface IImportedConfigMergeRequest {
  /** The bootstrap's guesses for the spec the source names; its assist providers are not asked. */
  guess: IInitEmitInput;
  /**
   * The keys the source maps, in the order the adapter and the annotation engine produced them.
   * Each replaces whatever the guess holds at its key path, as a whole.
   */
  mappedFragments: readonly IConfigFragment[];
  /** The spec the guess was made from, absolute, POSIX; the `Import/Guessed` Note points at it. */
  specPath: string;
}
