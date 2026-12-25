import type { ISkippableTargetConfig } from './i-skippable-target-config.js';
import type { IOpenApiTargetOptionsConfig } from './i-openapi-target-options-config.js';

/** `targets.openapi`: the target that writes the decorated OpenAPI specs (F32). */
export interface IOpenApiTargetConfig extends ISkippableTargetConfig {
  /** The target's options. */
  readonly options?: IOpenApiTargetOptionsConfig;
}
