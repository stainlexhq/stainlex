/** Where the JSR publish workflow is written, named as the npm and PyPI ones are. */
export const jsrPublishWorkflowPath = '.github/workflows/publish-jsr.yml';

/** Where the JSR publish script is written. */
export const jsrPublishScriptPath = 'bin/publish-jsr';

/** JSR's own config file (https://jsr.io/docs/package-configuration, read 2027-01-01). */
export const jsrConfigPath = 'jsr.json';

/** The secret a token-mode JSR publish reads, and the release doctor checks (F39's table). */
export const jsrTokenVariable = 'JSR_TOKEN';

/**
 * The Deno the script publishes with, from the npm package `deno`: the version a generated MCP server installs too
 * (`mcpDenoVersions.installed`), which a spec compares.
 */
export const jsrPublishDenoVersion = '2.9.9';

/** The source folder JSR publishes, and the module that is the package's one entry point. */
const sourceDirectory = 'src';

/**
 * Writes `jsr.json`: the package's name, its entry point and the files JSR gets.
 *
 * @remarks
 * It names no version: `bin/publish-jsr` writes the one of `package.json` into it, so a release has one place to change.
 * JSR takes the TypeScript source, never the build.
 *
 * @param packageName - the name on JSR, `@scope/name`.
 * @returns the file's text.
 */
export const buildJsrConfig = (packageName: string): string =>
  `${JSON.stringify(
    {
      name: packageName,
      exports: `./${sourceDirectory}/index.ts`,
      publish: {
        include: ['CHANGELOG.md', 'LICENSE', 'README.md', jsrConfigPath, sourceDirectory],
      },
    },
    null,
    2,
  )}\n`;

/**
 * The text of `bin/publish-jsr`: publish the SDK's source with `deno publish`.
 *
 * @remarks
 * Stainlex's own, UNCONFIRMED: no pinned SDK publishes to JSR (release workflow observed, §8). JSR documents
 * `npx jsr publish`, which downloads a Deno and runs `deno publish` (https://jsr.io/docs/publishing-packages, read
 * 2027-01-01); here the version of Deno is pinned. Its options:
 * - `--unstable-sloppy-imports`: the SDK's imports have no file extension, and Deno writes them out in what it uploads;
 * - `--allow-slow-types`, `--no-check`: the SDK's own `scripts/lint` checks its types, and JSR only works out fewer
 *   docs for a type that is not written out;
 * - `--allow-dirty`: the version was just written into `jsr.json`, and the install may have written a lock file;
 * - `--no-lock`: the publish writes none of its own.
 *
 * The version is written into `jsr.json` rather than given as `--set-version`, which leaves the uploaded `jsr.json`
 * without one: JSR compares the two (https://jsr.io/docs/troubleshooting, `configFileVersionMismatch`).
 *
 * Deno skips a version JSR has and ends well, so a second run succeeds. Deno takes the token as an argument alone;
 * tracing is off around it, so it is never printed.
 */
export const jsrPublishScript = `#!/usr/bin/env bash

set -euxo pipefail

# A token publishes when ${jsrTokenVariable} is set. Without one, JSR trusted publishing (OIDC) needs a
# GitHub Actions job with the id-token: write permission, in the repository the package is linked to.
set +x
if [[ -z "\${${jsrTokenVariable}:-}" && -z "\${ACTIONS_ID_TOKEN_REQUEST_TOKEN:-}" ]]; then
  echo "ERROR: set ${jsrTokenVariable}, or run in a GitHub Actions job with the id-token: write permission"
  exit 1
fi

# The version is the one of package.json, and JSR reads it in its own config file. JSR gets the TypeScript
# source, so nothing is built.
node -e '
  const { readFileSync, writeFileSync } = require("node:fs");
  const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
  const { version } = readJson("package.json");
  writeFileSync("${jsrConfigPath}", JSON.stringify({ ...readJson("${jsrConfigPath}"), version }, null, 2) + "\\n");
'

# A version JSR has is skipped, so running this twice succeeds. Tracing stays off: Deno takes the
# token as an argument.
npx --yes deno@${jsrPublishDenoVersion} publish --unstable-sloppy-imports --allow-slow-types \\
  --no-check --allow-dirty --no-lock \${${jsrTokenVariable}:+--token "$${jsrTokenVariable}"}
`;
