import type { IDocsSearchLanguageEntry } from './i-docs-search-language-entry.js';

/**
 * One method as the generated MCP server's docs search holds it (F31, D172, E-9).
 *
 * @remarks
 * The record mux-ts embeds (`packages/mcp-server/src/local-docs-search.ts:13-25,52-86@39adf9c`),
 * adopted as observed (U-1). Projected from SDKJSON by `DocsSearchService.toMethodEntries`.
 */
export interface IDocsSearchMethodEntry {
  /** The method's config name, such as `create`. */
  name: string;
  /** The path alone, such as `/accounts` (SDKJSON's `endpoint` without its method). */
  endpoint: string;
  /** The HTTP method, lower case. */
  httpMethod: string;
  /** The summary, `''` when it has none. */
  summary: string;
  /** The description, `''` when it has none. */
  description: string;
  /** The method's SDKJSON path, `(resource) a.b > (method) m`. */
  stainlessPath: string;
  /** The call in the primary language, such as `client.accounts.create`. */
  qualified: string;
  /** The parameters as declaration text; absent until a declaration writer gives them. */
  params?: readonly string[];
  /** The response as declaration text; absent until a declaration writer gives it. */
  response?: string;
  /** The method's page as Markdown; absent until a declaration writer gives it. */
  markdown?: string;
  /** Each language's call and snippet, in `docs.languages` order; absent when no language has one. */
  perLanguage?: Readonly<Record<string, IDocsSearchLanguageEntry>>;
}
