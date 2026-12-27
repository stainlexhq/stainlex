/**
 * One snippet in SDKJSON: `snippets[<key>][<stainlessPath>][<name>]` (F36, F45, D172).
 *
 * @remarks
 * docs-ui reads `.content` (docs-platform `packages/docs-ui/src/contexts/docs.tsx:74`,
 * `markdown/utils.ts:47@5ae2b1f`).
 */
export interface ISdkJsonSnippet {
  /** The snippet: a whole program, LF line ends, no trailing LF. */
  content: string;
}
