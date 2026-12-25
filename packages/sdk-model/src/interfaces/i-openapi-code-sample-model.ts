import type { IOpenApiCodeSampleLanguageModel } from './i-openapi-code-sample-language-model.js';

/** The code samples written into the decorated spec (F36). */
export interface IOpenApiCodeSampleModel {
  /** The providers that are on, named as the config names them (`mintlify`, `bump.sh`), in config order. */
  providers: readonly string[];
  /** The languages `openapi.code_sample_languages` names, in config order; any other keeps its default. */
  languages: readonly IOpenApiCodeSampleLanguageModel[];
}
