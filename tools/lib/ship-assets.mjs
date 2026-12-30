// What the action's bundle step ships beside `dist/main.mjs` besides the code (M6 task 586).
//
// Two kinds of file are read at run time and cannot be inlined: workspace files that a package finds
// from its own `import.meta.url` (target runtimes, conformance templates, scenarios, fixtures), and
// the side assets of a bundled dependency (Ruff's WebAssembly binary).
//
// The workspace files keep their repository-relative layout under `dist/tree/`, and the plugin below
// rewrites each workspace module's `import.meta.url` (and `import.meta.dirname`) to the address that
// module's source file would have under `dist/tree/`. Every relative path a package already writes,
// such as `../../runtime/`, then lands on the shipped copy with no change to the package.

import { copyFile, cp, mkdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

import { shippedMergeGrammarDirectory } from '../../packages/repo/src/constants/merge-grammar-directory.constant.ts';
import { dirname, join, relative, sep } from 'node:path';

import { createBarrelImportRewriter } from './barrel-imports.mjs';

/** Where, under `dist/`, the repository-relative layout is shipped. */
export const shippedTreeDirectory = 'tree';

/**
 * The workspace paths, relative to the repository root, that the generator packages read from
 * `import.meta.url` and `import.meta.dirname`: what the action ships, and the base of what the CLI
 * ships. Each is a file or a directory; a directory is shipped whole.
 * `packages/conformance/.fixtures/` is deliberately absent: it is built at run time.
 */
export const actionWorkspacePaths = [
  'packages/conformance/scenarios',
  'packages/conformance/fixtures',
  'packages/surface/readers',
  'packages/targets/cli/runtime',
  'packages/targets/cli/conformance',
  'packages/targets/docs/runtime',
  'packages/targets/go/runtime',
  'packages/targets/go/conformance',
  'packages/targets/python/runtime',
  'packages/targets/python/conformance',
  'packages/targets/typescript/runtime',
  'packages/targets/typescript/conformance',
];

/**
 * The pinned Postman converter's manifest and lock (F49, D161): shipped in the CLI's tree, never bundled, so
 * `postman setup` installs exactly them. Specs and the tarball check name the same path.
 */
export const postmanConverterWorkspacePath = 'packages/postman/converter';

/**
 * The vendored Postman collection v2.1 schema and its NOTICE (F49, D160): shipped in the CLI's tree because
 * `PostmanCollectionSchemaService` reads the JSON at run time. Specs and the tarball check name the same path.
 */
export const postmanSchemasWorkspacePath = 'packages/postman/schemas';

/**
 * The licences of the fonts the monitor's HTML pages embed (F48, task 1218): the SIL OFL 1.1 text of each typeface
 * and the NOTICE naming their sources, shipped in the CLI's tree because the bundle carries the fonts (OFL §2). The
 * tarball check requires every file of {@link monitorFontLicenceFiles} under this path.
 */
export const monitorFontsWorkspacePath = 'packages/monitor/fonts';

/** The files under {@link monitorFontsWorkspacePath} every CLI tarball must carry. */
export const monitorFontLicenceFiles = ['NOTICE', 'OFL-HostGrotesk.txt', 'OFL-MartianMono.txt'];

/**
 * The bundle's banner lines. A CommonJS dependency (TypeScript's compiler among them) calls `require`
 * and reads `__filename` and `__dirname`, none of which an ES module has, so the banner defines them.
 * The imports are aliased, because a bundled module may import `createRequire` or `fileURLToPath`
 * under its own name; {@link createAssetTreePlugin}'s `import.meta.dirname` rewrite calls
 * `bundleFileUrlToPath`. The three are `var`, not `const`: esbuild never sees the banner, so it renames
 * a bundled module's own top-level `var __filename` (Prettier's) only when some other module reads the
 * free `__filename`; a `const` here would then collide with it at load, and a second `var` is legal.
 */
export const commonJsShim = [
  "import { createRequire as createBundleRequire } from 'node:module';",
  "import { dirname as bundleDirname } from 'node:path';",
  "import { fileURLToPath as bundleFileUrlToPath } from 'node:url';",
  'var require = createBundleRequire(import.meta.url);',
  'var __filename = bundleFileUrlToPath(import.meta.url);',
  'var __dirname = bundleDirname(__filename);',
];

/**
 * Files a bundled dependency reads from beside itself, so they are copied beside `dist/main.mjs`:
 * Ruff's WebAssembly binary, which the Python target's formatter loads through `__dirname`, and
 * web-tree-sitter's runtime, which it loads from `new URL('web-tree-sitter.wasm', import.meta.url)`
 * when the AST merge first resolves a conflict (M6 task 596). Keyed by the module's file name,
 * because its directory is pnpm's, not ours.
 */
export const sideAssets = [
  { module: 'ruff_wasm.js', asset: 'ruff_wasm_bg.wasm' },
  { module: 'web-tree-sitter.js', asset: 'web-tree-sitter.wasm' },
];

/** The grammar files the AST merge loads, each with the package that ships it. */
export const grammarFiles = [
  { packageName: 'tree-sitter-typescript', file: 'tree-sitter-typescript.wasm' },
  { packageName: 'tree-sitter-python', file: 'tree-sitter-python.wasm' },
  { packageName: 'tree-sitter-go', file: 'tree-sitter-go.wasm' },
];

const toPosix = (path) => path.split(sep).join('/');

/**
 * An esbuild plugin that points each workspace module's `import.meta.url` and `import.meta.dirname`
 * at that module's place under `dist/tree/`.
 *
 * @param {string} repositoryRoot the repository root
 * @param {{ hasDirectImports?: boolean }} [options] `hasDirectImports`: also point each workspace import at the file
 *   that declares it (`barrel-imports.mjs`), which a bundle split into chunks needs. It is an option here because
 *   esbuild lets only one plugin load a file.
 * @returns {import('esbuild').Plugin}
 */
export function createAssetTreePlugin(repositoryRoot, { hasDirectImports = false } = {}) {
  const packagesRoot = join(repositoryRoot, 'packages') + sep;
  return {
    name: 'asset-tree',
    setup(build) {
      const rewriteImports = hasDirectImports
        ? createBarrelImportRewriter(build)
        : (source) => source;
      build.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
        if (path.includes(`${sep}node_modules${sep}`)) {
          return undefined;
        }
        const source = await rewriteImports(await readFile(path, 'utf8'), path);
        if (!path.startsWith(packagesRoot) || !source.includes('import.meta.')) {
          return { contents: source, loader: 'ts' };
        }
        const modulePath = `./${shippedTreeDirectory}/${toPosix(relative(repositoryRoot, path))}`;
        const directoryPath = `./${shippedTreeDirectory}/${toPosix(relative(repositoryRoot, dirname(path)))}`;
        const contents = source
          .replaceAll(
            /\bimport\.meta\.url\b/g,
            () => `new URL(${JSON.stringify(modulePath)}, import.meta.url).href`,
          )
          .replaceAll(
            /\bimport\.meta\.dirname\b/g,
            () => `bundleFileUrlToPath(new URL(${JSON.stringify(directoryPath)}, import.meta.url))`,
          );
        return { contents, loader: 'ts' };
      });
    },
  };
}

/**
 * Copies the given workspace paths into `<outDirectory>/tree/`, keeping each path's
 * repository-relative layout. Each path is a file or a directory; a directory is shipped whole.
 * Each bundle (the action's, the CLI's) names the paths its packages read from `import.meta.url`
 * and `import.meta.dirname`, so the copier ships only what it is given.
 *
 * @param {string} repositoryRoot the repository root
 * @param {string} outDirectory the bundle's `dist/`
 * @param {readonly string[]} workspacePaths the workspace paths to ship, relative to `repositoryRoot`
 * @param {(source: string) => boolean} [isShipped] whether a file or directory under them is shipped
 *   (default: all of it); the CLI leaves the runtimes' specs out of its published package
 */
export async function copyWorkspaceAssets(
  repositoryRoot,
  outDirectory,
  workspacePaths,
  isShipped = () => true,
) {
  for (const workspacePath of workspacePaths) {
    await cp(
      join(repositoryRoot, workspacePath),
      join(outDirectory, shippedTreeDirectory, workspacePath),
      { recursive: true, filter: isShipped },
    );
  }
}

/**
 * Copies {@link grammarFiles} into `<outDirectory>/tree/merge-grammars/`, each found from
 * `@stainlex/repo`, the package that depends on it.
 *
 * @param {string} repositoryRoot the repository root
 * @param {string} outDirectory the action's `dist/`
 */
export async function copyGrammarFiles(repositoryRoot, outDirectory) {
  const repoRequire = createRequire(join(repositoryRoot, 'packages/repo/package.json'));
  const target = join(outDirectory, shippedTreeDirectory, shippedMergeGrammarDirectory);
  await mkdir(target, { recursive: true });
  for (const { packageName, file } of grammarFiles) {
    const packageRoot = dirname(repoRequire.resolve(`${packageName}/package.json`));
    await copyFile(join(packageRoot, file), join(target, file));
  }
}

/**
 * Copies each side asset beside the bundle, and fails when its module is not in the bundle.
 *
 * @param {string} packageRoot the action's package root
 * @param {string} outDirectory the action's `dist/`
 * @param {readonly string[]} bundledInputs the bundle's input files, relative to `packageRoot`
 * @throws {Error} when a side asset's module is not among the inputs: the bundle would crash at
 *   import, so the build stops instead.
 */
export async function copySideAssets(packageRoot, outDirectory, bundledInputs) {
  for (const { module, asset } of sideAssets) {
    const input = bundledInputs.find((candidate) => candidate.split(/[\\/]/).pop() === module);
    if (input === undefined) {
      throw new Error(
        `The bundle has no ${module}, so ${asset} cannot be shipped and the bundle would fail at import.`,
      );
    }
    await copyFile(join(packageRoot, dirname(input), asset), join(outDirectory, asset));
  }
}
