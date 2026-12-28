/** One language of `openapi.code_sample_languages` (F36). */
export interface IOpenApiCodeSampleLanguageModel {
  /** The language, as the config names it, such as `curl`. */
  language: string;
  /** Whether its samples are written. */
  isEnabled: boolean;
}
