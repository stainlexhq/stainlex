import type { IOpenApiPublicationModel } from '@stainlex/sdk-model';

import type { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';
import type { ISampledMethod } from './i-sampled-method.js';

/** What the samples of every published file are judged by. */
export interface IFileSampleContext {
  /** What the target publishes. */
  publication: IOpenApiPublicationModel;
  /** The spec fields to write. */
  providers: readonly CodeSampleProvider[];
  /** The languages the config turns on. */
  languages: readonly string[];
  /** The methods that get samples. */
  methods: readonly ISampledMethod[];
}
