import type { IStainlessConfig } from './i-stainless-config.js';

/**
 * A validated `stainlex.yml`: every Stainless key, plus the stainlex-only keys features register.
 *
 * @remarks
 * No feature has registered a key yet, so this is `IStainlessConfig`. A feature adds its typed
 * sub-interface and one optional property by turning this into an interface that extends
 * `IStainlessConfig` (design section 2.6). Targets never read the property: the SDK model carries the value.
 */
export type IStainlexConfig = IStainlessConfig;
