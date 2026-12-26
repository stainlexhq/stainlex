/** One operation's sample in one language. */
export interface ICodeSample {
  /** The language, as `openapi.code_sample_languages` names it, such as `typescript` or `curl`. */
  language: string;
  /** The code: the SDKJSON snippet as it is. */
  source: string;
}
