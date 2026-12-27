import type { IOpenApiTargetFileConfig } from './i-openapi-target-file-config.js';

/** `targets.openapi.options` (F32). */
export interface IOpenApiTargetOptionsConfig {
  /** The spec files to write, by file name; they replace the default ones. */
  readonly files?: Readonly<Record<string, IOpenApiTargetFileConfig>>;
}
