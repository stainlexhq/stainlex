import type { IStainlexKeyDefinition } from './i-stainlex-key-definition.js';

/**
 * The stainlex-only keys one feature registers, exported from `<feature>-stainlex-keys.constant.ts` and
 * appended to `stainlexKeySets`.
 */
export interface IStainlexKeySet {
  /** The owning feature's id, for example `F43`; the id on the page that lists the keys in `stainlex_keys`. */
  readonly feature: string;
  /** Every key the feature adds. */
  readonly keys: readonly IStainlexKeyDefinition[];
}
