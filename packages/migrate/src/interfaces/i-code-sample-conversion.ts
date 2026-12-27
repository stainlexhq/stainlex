/**
 * What the hand-written `x-codeSamples` of one operation convert to.
 */
export interface ICodeSampleConversion {
  /** The operation's path, as the spec writes it. */
  path: string;
  /** The operation's HTTP method, lower case. */
  method: string;
  /** The snippet each stainlex language gets, in sample order. */
  snippets: ReadonlyMap<string, string>;
  /** One line per sample that converts to nothing: its language and why. */
  skipReasons: readonly string[];
}
