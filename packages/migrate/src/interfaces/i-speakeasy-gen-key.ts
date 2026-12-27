import type { ISpeakeasyGenContext } from './i-speakeasy-gen-context.js';

/**
 * The context a `gen.yaml` key's mapping runs in.
 */
export interface ISpeakeasyGenKey extends ISpeakeasyGenContext {
  /** The key path from the file root, such as `['python', 'packageName']`. */
  segments: readonly string[];
}
