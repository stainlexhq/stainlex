#!/usr/bin/env node
// Bundles the CLI into `<out>/dist/stainlex.mjs` and its chunks, with its assets beside them (release 0.1, R1.1,
// task 1104), on `apps/action/tools/bundle-action.mjs`'s pattern.
//
// `stainlex.mjs` and the chunks it imports hold what every command needs. Code behind an `import()`, such as the
// generators, is in chunks a command loads when it calls them, so `monitor daemon` never holds them in memory. The
// chunks lie beside `stainlex.mjs`, never in a folder: each finds the assets from its own address.
//
// Every `@stainlex/*` package and every third-party dependency is inlined, except the release
// dependencies (`releaseDependencyNames`, D-3), which the published package installs beside the bundle.
// Workspace packages resolve under the `source` condition, as the tests do. The files a package reads
// from its own `import.meta.url` are shipped under `dist/tree/` and found through the asset-tree plugin
// (D-1); a dependency's WebAssembly and the AST merge's grammar files are shipped too. A missing asset
// fails the build. Not minified and not obfuscated (R-5).
//
// Prism, the mock server, is bundled too, as its own CommonJS entry `dist/tree/prism/prism.cjs` that
// `PrismMockServer` launches first (R-8, task 1106), so `@scarf/scarf`, its install-time analytics,
// never installs on a user's machine (P8). The settings are the ones spike 1100 observed working.
//
// Needs `pnpm build` first: `packages/monitor-runners/dist/runtime` is that package's build output.
//
// Usage: node tools/bundle-cli.mjs [--out <dir>]   (from apps/cli; `pnpm bundle` runs it)
//   --out  where to write `dist/` (default: apps/cli/release, git-ignored)

import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { build } from 'esbuild';

import { shippedPrismEntry } from '../../../packages/mock-server/src/constants/shipped-prism-entry.constant.ts';
import { releaseDependencyNames } from '../src/constants/release-package.constant.ts';
import { prismPackageName } from '../../../tools/lib/toolchain-packages.mjs';
import {
  actionWorkspacePaths,
  commonJsShim,
  copyGrammarFiles,
  copySideAssets,
  copyWorkspaceAssets,
  createAssetTreePlugin,
  monitorFontsWorkspacePath,
  postmanConverterWorkspacePath,
  postmanSchemasWorkspacePath,
  shippedTreeDirectory,
} from '../../../tools/lib/ship-assets.mjs';

/**
 * The workspace paths the CLI's packages read from `import.meta.url`: the action's, plus the monitor's
 * script sandbox, its deploy templates and the prebuilt runner runtimes `monitor bundle` copies, the status page's
 * compose file (F50), and the pinned
 * Postman converter's manifest and lock (F49, D161), the vendored collection schema (F49, D160) and the licences of
 * the fonts the monitor's HTML pages embed (F48, task 1218).
 */
const cliWorkspacePaths = [
  ...actionWorkspacePaths,
  'packages/monitor/sandbox',
  'packages/monitor/templates',
  'packages/status/templates',
  'packages/monitor-runners/dist/runtime',
  postmanConverterWorkspacePath,
  postmanSchemasWorkspacePath,
  monitorFontsWorkspacePath,
];

/**
 * Whether a workspace file is shipped in the CLI's tree: everything but specs. The target runtimes keep
 * their `*.spec.ts` beside the code, and the writers already skip them, so they are dead weight in the
 * published package, which the tarball check (task 1107) refuses to carry.
 *
 * @param {string} source a file or directory under a shipped workspace path
 * @returns {boolean} `false` for a `*.spec.*` file
 */
const isShippedAsset = (source) => !/\.spec\.[^\\/]*$/.test(source);

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const repositoryRoot = resolve(packageRoot, '..', '..');

/**
 * An esbuild plugin that sends `jsonc-parser` to its ES module build (spike 1100): its UMD entry loads
 * `./impl/format` through a `require` parameter esbuild cannot follow, so Prism fails at start without
 * it. A global `mainFields: ['module', 'main']` is no alternative: it breaks `@jsdevtools/ono` at load.
 *
 * @type {import('esbuild').Plugin}
 */
const jsoncParserEsmPlugin = {
  name: 'jsonc-parser-esm',
  setup(build) {
    build.onResolve({ filter: /^jsonc-parser$/ }, ({ resolveDir }) => {
      const manifest = createRequire(join(resolveDir, 'index.js')).resolve(
        'jsonc-parser/package.json',
      );
      return { path: join(dirname(manifest), 'lib', 'esm', 'main.js') };
    });
  },
};

/**
 * Bundles Prism, as `@stainlex/mock-server` resolves it, into `<distDirectory>/tree/prism/prism.cjs`.
 *
 * @param {string} distDirectory the bundle's `dist/`
 * @returns {Promise<void>}
 * @throws {Error} when esbuild fails, or Prism is not installed for `@stainlex/mock-server`.
 */
async function buildPrismBundle(distDirectory) {
  const mockServerRequire = createRequire(
    join(repositoryRoot, 'packages/mock-server/package.json'),
  );
  await build({
    absWorkingDir: packageRoot,
    entryPoints: [mockServerRequire.resolve(`${prismPackageName}/dist/index.js`)],
    outfile: resolve(distDirectory, shippedTreeDirectory, shippedPrismEntry),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    plugins: [jsoncParserEsmPlugin],
    logLevel: 'warning',
    logOverride: { 'require-resolve-not-external': 'silent' },
  });
}

/**
 * Bundles the CLI into `<outDirectory>/dist/stainlex.mjs` and its chunks, ships its assets beside them, and bundles
 * Prism into `<outDirectory>/dist/tree/prism/prism.cjs`.
 *
 * @param {string} outDirectory the package directory the bundle's `dist/` is written under
 * @param {readonly string[]} externals the packages left out of the bundle and installed beside it
 * @returns {Promise<import('esbuild').Metafile>} which file of the CLI's bundle loads which
 * @throws {Error} when esbuild fails (either bundle), or an asset is missing (a side asset's module is
 *   not in the bundle, a workspace path or a grammar file does not exist): the bundle would fail at
 *   run time.
 */
export async function buildCliBundle(outDirectory, externals) {
  const distDirectory = resolve(outDirectory, 'dist');
  const { metafile } = await build({
    absWorkingDir: packageRoot,
    entryPoints: { stainlex: 'src/main.ts' },
    outdir: distDirectory,
    outExtension: { '.js': '.mjs' },
    chunkNames: '[name]-[hash]',
    bundle: true,
    splitting: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    conditions: ['source'],
    external: [...externals],
    banner: { js: commonJsShim.join('\n') },
    plugins: [createAssetTreePlugin(repositoryRoot, { hasDirectImports: true })],
    logLevel: 'warning',
    metafile: true,
  });
  await copySideAssets(packageRoot, distDirectory, Object.keys(metafile.inputs));
  await copyWorkspaceAssets(repositoryRoot, distDirectory, cliWorkspacePaths, isShippedAsset);
  await copyGrammarFiles(repositoryRoot, distDirectory);
  await buildPrismBundle(distDirectory);
  return metafile;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { out: { type: 'string' } } });
  await buildCliBundle(
    resolve(values.out ?? resolve(packageRoot, 'release')),
    releaseDependencyNames,
  );
}
