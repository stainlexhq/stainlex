/**
 * One language's README as the generated MCP server's docs search holds it (F31, D172).
 *
 * @remarks
 * mux-ts embeds `{ language, content }` per language (`packages/mcp-server/src/local-docs-search.ts:12053-12058@39adf9c`).
 * M9's `IDocsIndexReadme`.
 */
export interface IDocsSearchReadmeEntry {
  /** The snippet language, such as `typescript`. */
  language: string;
  /** The README text, as the target writes it. */
  content: string;
}
