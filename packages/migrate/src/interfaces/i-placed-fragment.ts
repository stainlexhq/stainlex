import type { IConfigFragment } from './i-config-fragment.js';

/**
 * A config fragment and the annotated spec node it came from (M19 design §4.2), so a conflict can
 * name both sides.
 */
export interface IPlacedFragment {
  /** The fragment. */
  fragment: IConfigFragment;
  /** The JSON pointer of the node whose annotation produced it. */
  pointer: string;
}
