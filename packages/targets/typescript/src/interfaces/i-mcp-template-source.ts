/**
 * One set of templates the generated MCP server ships: a folder under `runtime/`, and where its files go
 * (F31, M8 task 727).
 */
export interface IMcpTemplateSource {
  /** The folder, POSIX and relative to `runtime/`. Every file in it ships, sub-folders included. */
  templateFolder: string;
  /** Where the files go, POSIX and relative to the SDK's root. */
  outputDirectory: string;
  /** Sub-folders that are another set's, relative to `templateFolder`, so an option of their own ships them. */
  excludedFolders: readonly string[];
}
