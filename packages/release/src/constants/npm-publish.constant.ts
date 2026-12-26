import { rootPackageDirectory } from '@stainlex/sdk-model';

/** Where the npm publish workflow is written (release workflow observed, §5). */
export const npmPublishWorkflowPath = '.github/workflows/publish-npm.yml';

/** Where the npm publish script is written (release workflow observed, §5.4). */
export const npmPublishScriptPath = 'bin/publish-npm';

/** The secret a token-mode npm publish reads, and the release doctor checks (§5.2, §5.5). */
export const npmTokenVariable = 'NPM_TOKEN';

/**
 * The npm version the script installs and publishes with, in either auth mode: trusted publishing
 * needs a recent npm. `11.6.2` is the value observed in `hy-ts bin/publish-npm:66@22f83f9`; whether
 * Stainless pins it is UNCONFIRMED.
 */
export const publishNpmVersion = '11.6.2';

/**
 * The per-package steps of `bin/publish-npm`: read the name and version, skip a version already on
 * the registry, pick the dist-tag, and publish with a recent npm.
 *
 * @param oidcInstall - the script lines that install and run the recent npm beside the SDK.
 */
function buildPackagePublishSteps(oidcInstall: string): string {
  return `# The name and version this release publishes.
PACKAGE_NAME="$(jq -r -e '.name' ./package.json)"
VERSION="$(jq -r -e '.version' ./package.json)"

# A version already on the registry is not published again, so running this twice succeeds.
if [[ "$(npm view "$PACKAGE_NAME@$VERSION" version 2>/dev/null || true)" == "$VERSION" ]]; then
  echo "$PACKAGE_NAME@$VERSION is already on the registry; nothing to publish."
  exit 0
fi

# The last published version. A package never published answers with an E404 error object.
NPM_INFO="$(npm view "$PACKAGE_NAME" version --json 2>/dev/null || true)"
if echo "$NPM_INFO" | jq -e '.error.code == "E404"' > /dev/null 2>&1; then
  LAST_VERSION=""
elif echo "$NPM_INFO" | jq -e '.error' > /dev/null 2>&1; then
  echo "ERROR: npm view returned an error:"
  echo "$NPM_INFO"
  exit 1
else
  LAST_VERSION="$(echo "$NPM_INFO" | jq -r '.')"
fi

# The dist-tag: a pre-release (alpha, beta, rc) is tagged with its word once a stable version is
# published, so it does not become latest. Otherwise the tag is latest.
TAG="latest"
if [[ "$VERSION" =~ -([a-zA-Z]+) ]]; then
  PRERELEASE_WORD="\${BASH_REMATCH[1]}"
  if [[ -n "$LAST_VERSION" && ! "$LAST_VERSION" =~ -([a-zA-Z]+) ]]; then
    TAG="$PRERELEASE_WORD"
  fi
fi

# Naming an access level changes the level of a package npm has, so "public" is for a new package only: a private one
# stays private. Trusted publishing cannot create a package, so there npm has it, also when it does not show it.
ACCESS_OPTION=""
if [[ -n "$LAST_VERSION" || "$LOGIN" == "oidc" ]] && [[ "$(jq -r '.publishConfig.access' ./package.json)" == "public" ]]; then
  ACCESS_OPTION="--no-access"
fi

# Trusted publishing needs a recent npm, installed beside the SDK rather than over the runner's.
${oidcInstall}`;
}

/**
 * Builds the text of `bin/publish-npm`.
 *
 * @param buildCommand - how the SDK's package manager runs its `build` script, e.g. `pnpm run build`.
 * @param packageDirectories - the directories of the npm packages to publish, in publish order. One
 *   root package (`.`) publishes from the script's own directory; several are published in turn, each
 *   from its own directory (F38, D178, M8 task 725).
 * @returns the script.
 * @remarks
 * Shaped from `hy-ts bin/publish-npm@22f83f9` (release workflow observed, §5.4; bot-only): the token
 * is optional and, without one, the job must hold the id-token permission; the package name and
 * version are read with `jq`; the dist-tag is the pre-release word when the last published version
 * is stable, else `latest` (`:45-63`); an `npm@11.6.2` installed beside the SDK publishes.
 * Stainlex's own, UNCONFIRMED choices:
 * - the package publishes from its root, not from `dist/`: stainlex's `scripts/build` writes no
 *   `dist/package.json`, and the root `package.json` names `dist/` as its entry points;
 * - a version already on the registry is not published again (`npm view <name>@<version>`), so a
 *   re-run succeeds (F39 "idempotent publishing"; §5.4 observes no such check);
 * - that npm publishes for every package manager, where `hy-ts` runs `pnpm publish --npm-path`;
 * - `publishConfig.access: public` takes effect for a new package only (`--no-access` otherwise): npm's documentation of
 *   `access` says that naming a level "will change the access for an existing package"
 *   (https://docs.npmjs.com/cli/v11/using-npm/config, read 2026-12-26), which would open a private one;
 * - the token is never printed or written to disk: tracing is off while it is handled, and the npm
 *   config holds the literal reference `${NPM_TOKEN}`, which npm expands when it reads the file.
 *   `hy-ts :3-6` traces the block under `set -eux` and writes the token itself;
 * - `pipefail` beside `-eux`, where `hy-ts :3` sets `-eux` alone.
 */
export function buildNpmPublishScript(
  buildCommand: string,
  packageDirectories: readonly string[] = [rootPackageDirectory],
): string {
  const header = `#!/usr/bin/env bash

set -euxo pipefail

# A token publishes when ${npmTokenVariable} is set. Without one, npm trusted publishing (OIDC)
# needs a GitHub Actions job with the id-token: write permission. Tracing is off here, so the token
# is never printed, and the npm config holds a reference that npm expands, never the token itself.
set +x
LOGIN="token"
if [[ -n "\${${npmTokenVariable}:-}" ]]; then
  npm config set '//registry.npmjs.org/:_authToken' '\${${npmTokenVariable}}'
elif [[ -z "\${ACTIONS_ID_TOKEN_REQUEST_TOKEN:-}" ]]; then
  echo "ERROR: set ${npmTokenVariable}, or run in a GitHub Actions job with the id-token: write permission"
  exit 1
else
  LOGIN="oidc"
fi
set -x

# Trusted publishing refuses a package whose \`repository\` is not the one that publishes it, so a package.json without
# one gets this repository's.
if [[ -n "\${GITHUB_REPOSITORY:-}" && "$(jq -r '.repository' ./package.json)" == "null" ]]; then
  npm pkg set repository.type=git "repository.url=git+$GITHUB_SERVER_URL/$GITHUB_REPOSITORY.git"
fi

${buildCommand}
`;
  const isRootOnly =
    packageDirectories.length === 1 && packageDirectories[0] === rootPackageDirectory;
  if (isRootOnly) {
    return `${header}
${buildPackagePublishSteps(`npm install --prefix ../oidc/ npm@${publishNpmVersion}
"$(cd ../ && pwd)/oidc/node_modules/.bin/npm" publish --tag "$TAG" \${ACCESS_OPTION:+"$ACCESS_OPTION"}`)}
`;
  }
  const publishPackage = buildPackagePublishSteps(
    `npm install --prefix "$SDK_ROOT/../oidc/" npm@${publishNpmVersion}
"$SDK_ROOT/../oidc/node_modules/.bin/npm" publish --tag "$TAG" \${ACCESS_OPTION:+"$ACCESS_OPTION"}`,
  )
    .split('\n')
    .map((line) => (line === '' ? line : `  ${line}`))
    .join('\n');
  return `${header}
# Each package publishes from its own directory, in a subshell, so its \`cd\` and \`exit\` stay there.
SDK_ROOT="$(pwd)"
publish_package() {
  cd "$SDK_ROOT/$1"
${publishPackage}
}

for PACKAGE_DIRECTORY in ${packageDirectories.join(' ')}; do
  (publish_package "$PACKAGE_DIRECTORY")
done
`;
}
