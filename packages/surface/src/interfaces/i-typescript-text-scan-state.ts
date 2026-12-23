/** Where a scan of TypeScript type text stands: how many brackets are open, and the open quote. */
export interface ITypeScriptTextScanState {
  /** The number of `(`, `[`, `{` and `<` not yet closed. */
  depth: number;
  /** The quote of the string literal the scan is inside, or `''` outside one. */
  openQuote: string;
}
