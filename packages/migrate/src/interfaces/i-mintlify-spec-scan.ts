/**
 * What the Mintlify importer counts in the project's spec: the operations that carry docs-only or
 * hand-written extensions.
 */
export interface IMintlifySpecScan {
  /** Operations carrying `x-mint`. */
  mintOperations: number;
  /** Operations carrying `x-codeSamples` or `x-code-samples`. */
  codeSampleOperations: number;
}
