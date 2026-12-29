/**
 * Copies the given workspace paths into `<outDirectory>/tree/`, keeping each path's repository-relative
 * layout, less any file or directory `isShipped` refuses (default: none).
 */
export function copyWorkspaceAssets(
  repositoryRoot: string,
  outDirectory: string,
  workspacePaths: readonly string[],
  isShipped?: (source: string) => boolean,
): Promise<void>;

/** The workspace paths the action ships, which the CLI's list extends. */
export const actionWorkspacePaths: readonly string[];

/** The Postman converter's manifest and lock directory, shipped whole in the CLI's tree (F49, D161). */
export const postmanConverterWorkspacePath: string;

/** The vendored Postman collection v2.1 schema and its NOTICE, shipped whole in the CLI's tree (F49, D160). */
export const postmanSchemasWorkspacePath: string;

/** The embedded fonts' OFL texts and NOTICE, shipped whole in the CLI's tree (F48, task 1218). */
export const monitorFontsWorkspacePath: string;

/** The files under `monitorFontsWorkspacePath` every CLI tarball must carry. */
export const monitorFontLicenceFiles: readonly string[];

/** The bundle banner's lines, defining `require`, `__filename` and `__dirname` for CommonJS dependencies. */
export const commonJsShim: readonly string[];

/**
 * An esbuild plugin that points each workspace module's `import.meta.url` at its place under `dist/tree/`, and with
 * `hasDirectImports` each workspace import at the file that declares it.
 */
export function createAssetTreePlugin(
  repositoryRoot: string,
  options?: { readonly hasDirectImports?: boolean },
): import('esbuild').Plugin;

/** Copies the AST merge's grammar files into `<outDirectory>/tree/merge-grammars/`. */
export function copyGrammarFiles(repositoryRoot: string, outDirectory: string): Promise<void>;

/**
 * Copies each side asset beside the bundle.
 *
 * @throws Error when a side asset's module is not among the bundle's inputs.
 */
export function copySideAssets(
  packageRoot: string,
  outDirectory: string,
  bundledInputs: readonly string[],
): Promise<void>;
