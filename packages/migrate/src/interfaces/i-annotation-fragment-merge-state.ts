import type { IPaginationSchemeDedupContext } from './i-pagination-scheme-dedup-context.js';
import type { IPlacedFragment } from './i-placed-fragment.js';

/**
 * The state `AnnotationFragmentMergeService` joins fragments in, during one merge.
 */
export interface IAnnotationFragmentMergeState extends IPaginationSchemeDedupContext {
  /** The endpoints proposed for `unspecified_endpoints`, each once, in walk order. */
  unspecifiedEndpoints: string[];
  /** Each list key, to the index in `kept` its one fragment holds. */
  listIndexes: Map<string, number>;
  /** The fragments kept so far, a list's one fragment holding a placeholder until the end. */
  kept: IPlacedFragment[];
}
