import type { IConfigFragment } from './i-config-fragment.js';

/**
 * What a `gen.yaml` maps to.
 */
export interface ISpeakeasyGenMapping {
  /** The stainlex.yml keys it sets, in a stable order. */
  fragments: readonly IConfigFragment[];
  /** The language block's `version`, which seeds the release manifest when `gen.lock` has none; or `null`. */
  blockVersion: string | null;
}
