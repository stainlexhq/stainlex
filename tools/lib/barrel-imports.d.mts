/**
 * Creates the rewriter of one build, which points a module's `@stainlex/*` imports at the files that declare them.
 *
 * @param build - resolves each specifier as the bundle does.
 * @returns rewrites one module: its source and its path in, its source out.
 */
export function createBarrelImportRewriter(
  build: import('esbuild').PluginBuild,
): (source: string, path: string) => Promise<string>;
