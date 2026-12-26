/**
 * An API whose methods share one deeply nested error body, for the specs that measure what it costs.
 */
export interface INestedErrorApi {
  /** The whole spec. */
  specYaml: string;
  /** The whole config: one resource with every method, and no error schema among its models. */
  configYaml: string;
}
