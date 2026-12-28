/**
 * The text of a generated SDK's `scripts/build`: compiles the SDK twice, as CommonJS and as ES
 * modules, into `dist`, then loads both through the package's own `exports` map (F21 acceptance 2,
 * TS-5).
 *
 * @remarks
 * - AN's `scripts/build` compiles both module kinds in one `tsc-multi` run (AN-M2c 5). Stainlex
 *   adds no devDependency for it (TS-5), so it runs the SDK's own `tsc` twice instead: once with
 *   `tsconfig.build.json` as written, CommonJS into `dist`, which `main`, `types` and every
 *   `require` condition name; once with `--module esnext` into the scratch directory `dist-esm`.
 *   `scripts/utils/postprocess-files.cjs` turns that scratch build into `dist/**\/*.mjs` and
 *   `*.d.mts`, which the `import` conditions and `.`'s top-level `types` and `default` name.
 * - `tsconfig.build.json` is left as it is: the parity harness compiles a generated SDK with it as
 *   CommonJS.
 * - The ES module pass sets no `importHelpers` (it would need `tslib`, a new dependency) and no
 *   source or declaration maps, whose references the renaming would break.
 * - The two `node -e` lines require and import the package by its own name, from its root. Node
 *   resolves a package's own name through its `exports` map, so both outputs and the map are
 *   checked, as AN's build checks its two outputs load (AN-M2c 5). The name is read from
 *   `package.json`, so the text needs no placeholder.
 * - `tsc` is the SDK's own devDependency, run from `node_modules/.bin` as `scripts/test` runs Jest.
 * - Run through `bash` by `scripts/build-all`, so it needs no executable bit.
 * - UNCONFIRMED: this `scripts/build` is stainlex's own (amendment 4). AN has a file of the same
 *   name, but its steps here (two `tsc` passes, no copy into `dist/src`, no `dist/package.json`)
 *   are not AN's, and whether a Stainless-generated SDK's `scripts/build` matches AN's is not
 *   observed beyond AN.
 * - UNCONFIRMED: AN's build also runs `scripts/utils/fix-index-exports.cjs` on the CommonJS index,
 *   so that `new module.exports()` works for CommonJS callers (AN-M2c 5). Stainlex does not
 *   reproduce that patch; what it changes beyond that stated purpose is not observed.
 */
export const sdkBuildScript = `#!/usr/bin/env bash

set -euo pipefail

cd "$(dirname "$0")/.."

rm -rf dist dist-esm

echo "==> Compiling CommonJS into dist"
./node_modules/.bin/tsc -p tsconfig.build.json

echo "==> Compiling ES modules into dist as .mjs and .d.mts"
./node_modules/.bin/tsc -p tsconfig.build.json --module esnext --outDir dist-esm
node scripts/utils/postprocess-files.cjs dist-esm dist
rm -rf dist-esm

echo "==> Loading the package by require and by import"
node -e 'require(require("./package.json").name)'
node -e 'import(require("./package.json").name)'
`;

/**
 * The text of a generated SDK's `scripts/build-all`, which `package.json`'s `build` script runs:
 * it builds everything the package publishes, which for a generated SDK is the SDK alone, through
 * `scripts/build`.
 *
 * @remarks
 * AN's `build` script runs `scripts/build-all`, which runs `scripts/build` and then builds each
 * sub-package under `packages/` (AN-M2c 5). A generated SDK has no sub-packages, so this one only
 * runs `scripts/build`; the names follow AN's so a user finds the same entry points.
 */
export const sdkBuildAllScript = `#!/usr/bin/env bash

set -euo pipefail

cd "$(dirname "$0")/.."

bash ./scripts/build
`;

/**
 * The text of `scripts/build-all` for an SDK that has packages beside it (`packages/*`, today the MCP
 * server): the SDK's own build, then each package's `build`, in name order (F31, D197, M9 task 753).
 *
 * @remarks
 * Without this step `build-all` builds the SDK alone, and a package in `packages/` is published with no
 * `dist`. It is written only when the SDK has such a package, so an SDK without one keeps
 * `sdkBuildAllScript` byte for byte. A package is built by the `build` file in its directory, run with
 * `bash` so it needs no executable bit.
 */
export const sdkBuildAllWithPackagesScript = `${sdkBuildAllScript}
for package in packages/*/; do
  if [ -f "$package/build" ]; then
    echo "==> Building $package"
    (cd "$package" && bash ./build)
  fi
done
`;

/**
 * Chooses the text of `scripts/build-all`.
 *
 * @param hasPackages - whether the SDK has packages beside it (`mcp_server`).
 * @returns the script that builds them too, or the SDK-only one, byte for byte as before.
 */
export function resolveSdkBuildAllScript(hasPackages: boolean): string {
  return hasPackages ? sdkBuildAllWithPackagesScript : sdkBuildAllScript;
}
