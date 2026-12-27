import type { IFernSdkConfigOutput } from './i-fern-sdk-config-output.js';
import type { IFernSdkConfigSpec } from './i-fern-sdk-config-spec.js';
import type { IFernSdkConfigTarget } from './i-fern-sdk-config-target.js';

/**
 * `sdk-config.yml`, the current SDK config, as far as the importer reads it
 * (https://buildwithfern.com/learn/sdks/reference/sdk-config, retrieved 2026-12-24).
 */
export interface IFernSdkConfigFile {
  /** `source.specs[]`, in file order. */
  specs: readonly IFernSdkConfigSpec[];
  /** The top-level `output`, the default of every target, or `null`. */
  output: IFernSdkConfigOutput | null;
  /** `targets[]`, in file order. */
  targets: readonly IFernSdkConfigTarget[];
}
