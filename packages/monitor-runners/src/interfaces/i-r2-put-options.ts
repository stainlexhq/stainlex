import type { IR2Conditional } from './i-r2-conditional.js';
import type { IR2HttpMetadata } from './i-r2-http-metadata.js';

/**
 * The options of an R2 `put` (F48, M16 appendix §A.3, facts G9): only the members the report and history stores set.
 */
export interface IR2PutOptions {
  /** The object's HTTP metadata. */
  httpMetadata: IR2HttpMetadata;
  /** The condition the write needs; absent for an unconditional write. */
  onlyIf?: IR2Conditional;
}
