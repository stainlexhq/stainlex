/** One entry of `targets.openapi.options.files` (F32). */
export interface IOpenApiTargetFileConfig {
  /** What is applied to the spec before the file is written; absent for the spec as it is. */
  readonly with?: ReadonlyArray<'code-samples' | 'transforms'>;
}
