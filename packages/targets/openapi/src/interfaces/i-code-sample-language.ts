/** How the docs tools name one sample language (F36). */
export interface ICodeSampleLanguage {
  /** The language, as `openapi.code_sample_languages` names it. */
  language: string;
  /** Its `lang` in `x-codeSamples`. */
  sampleName: string;
  /** Its name in ReadMe's `x-readme`. */
  readmeName: string;
  /** The names, in lower case, a hand-written sample or a config may give it. */
  otherNames: readonly string[];
}
