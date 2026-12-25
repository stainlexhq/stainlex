import { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';

/**
 * The spec field each `openapi.code_samples` value stands for (F36). Source: the provider table of
 * https://www.stainless.com/docs/docs-integrations/ (Wayback, retrieved 2026-12-26).
 */
export const codeSampleProvidersByName: ReadonlyMap<string, CodeSampleProvider> = new Map([
  ['mintlify', CodeSampleProvider.xCodeSamples],
  ['redocly', CodeSampleProvider.xCodeSamples],
  ['bump.sh', CodeSampleProvider.xCodeSamples],
  ['gitbook', CodeSampleProvider.xCodeSamples],
  ['x-codeSamples', CodeSampleProvider.xCodeSamples],
  ['readme', CodeSampleProvider.readme],
  ['stainless', CodeSampleProvider.stainless],
]);
