/**
 * A method with `mcp: false`, as docs search needs it to keep its calls out of the READMEs (F31, U-3).
 */
export interface IDocsSearchHiddenMethod {
  /** The method's SDKJSON path. */
  stainlessPath: string;
  /** The call its config names give, such as `client.accounts.create`. */
  fallbackQualified: string;
}
