import type { IDocsSearchExample } from './i-docs-search-example.js';

/**
 * One language's part of a docs-search method entry: `perLanguage[<language>]` (F31, E-9).
 *
 * @remarks
 * Observed in the MCP server's embedded docs-search records (mux-ts
 * `packages/mcp-server/src/local-docs-search.ts:8-11@39adf9c`); no Stainless-vintage pin shows it (U-1).
 */
export interface IDocsSearchLanguageEntry {
  /** The call as the language writes it, such as `client.accounts.create`; absent when unknown. */
  method?: string;
  /** The language's snippet: a whole program, or the curl command for `http`; absent when none. */
  example?: string;
  /** The language's named examples, in spec order; absent when it has none. */
  examples?: readonly IDocsSearchExample[];
}
