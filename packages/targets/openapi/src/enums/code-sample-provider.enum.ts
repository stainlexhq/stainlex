/** The spec field a docs tool reads code samples from (F36). */
export enum CodeSampleProvider {
  /** ReadMe's `x-readme`. */
  readme = 'readme',
  /** `x-codeSamples`, which Mintlify, Redocly, Bump.sh and GitBook read. */
  xCodeSamples = 'x-codeSamples',
  /** Stainless's own `x-stainless-snippets`. */
  stainless = 'stainless',
}
