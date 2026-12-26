import type { IDocsSearchHiddenMethod } from './i-docs-search-hidden-method.js';
import type { IDocsSearchMethodEntry } from './i-docs-search-method-entry.js';
import type { ISdkJson } from './i-sdk-json.js';

/**
 * What docs search carries down SDKJSON's resource tree (F31).
 */
export interface IDocsSearchWalk {
  /** The SDKJSON. */
  sdkJson: ISdkJson;
  /** The language `qualified` is written in. */
  primaryLanguage: string;
  /** The entries built so far, appended in SDKJSON order. */
  entries: IDocsSearchMethodEntry[];
  /** The methods with `mcp: false` met so far, in SDKJSON order. */
  hiddenMethods: IDocsSearchHiddenMethod[];
}
