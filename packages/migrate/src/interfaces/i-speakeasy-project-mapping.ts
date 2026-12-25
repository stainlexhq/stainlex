import type { IConfigFragment } from './i-config-fragment.js';

/**
 * Every key a Speakeasy project maps to stainlex.yml.
 */
export interface ISpeakeasyProjectMapping {
  /** The keys it sets, in a stable order. */
  fragments: readonly IConfigFragment[];
  /** The language block's `version`, which seeds the release manifest when `gen.lock` has none. */
  blockVersion: string | null;
}
