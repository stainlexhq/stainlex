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

/** The steps of `bin/publish-npm` that choose how to log in to npm, and keep the choice in `LOGIN`. */
const npmLoginSteps = `# A token publishes when ${npmTokenVariable} is set. Without one, npm trusted publishing (OIDC)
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
set -x`;

/**
 * Builds the text of `bin/publish-npm`.
 *
 * @param buildCommand - how the SDK's package manager runs its `build` script, e.g. `pnpm run build`.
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
 * - a new package is published publicly, because npm publishes one with a scope privately unless told otherwise
 *   (https://docs.npmjs.com/creating-and-publishing-scoped-public-packages, read 2026-12-26). Only the registry's E404
 *   says that a package is new, and only a token can create one: trusted publishing needs a package that exists (F39,
 *   "Per registry"). No other publish names a level, since a level named for an existing package changes who may see it
 *   (https://docs.npmjs.com/cli/v11/using-npm/config, read 2026-12-26). A level the user set in an
 *   npm config stands. Beside a `publishConfig` none is named either: `npm publish` obeys it and `npm view` does not, so
 *   the two may ask different registries;
 * - a `package.json` without a `repository` gets the publishing one, for this publish only;
 * - the token is never printed or written to disk: tracing is off while it is handled, and the npm
 *   config holds the literal reference `${NPM_TOKEN}`, which npm expands when it reads the file.
 *   `hy-ts :3-6` traces the block under `set -eux` and writes the token itself;
 * - `pipefail` beside `-eux`, where `hy-ts :3` sets `-eux` alone.
 */
export function buildNpmPublishScript(buildCommand: string): string {
  return `#!/usr/bin/env bash

set -euxo pipefail

${npmLoginSteps}

# Trusted publishing refuses a package whose \`repository\` is not the one that publishes it, so a package.json without
# one gets this repository's.
if [[ -n "\${GITHUB_REPOSITORY:-}" && "$(jq -r '.repository' ./package.json)" == "null" ]]; then
  npm pkg set repository.type=git "repository.url=git+$GITHUB_SERVER_URL/$GITHUB_REPOSITORY.git"
fi

${buildCommand}

# The name and version this release publishes.
PACKAGE_NAME="$(jq -r -e '.name' ./package.json)"
VERSION="$(jq -r -e '.version' ./package.json)"

# A version already on the registry is not published again, so running this twice succeeds.
if [[ "$(npm view "$PACKAGE_NAME@$VERSION" version 2>/dev/null || true)" == "$VERSION" ]]; then
  echo "$PACKAGE_NAME@$VERSION is already on the registry; nothing to publish."
  exit 0
fi

# The last published version, by the latest tag whatever tag the npm config names. A package never published answers with
# an E404 error object; an empty answer is not one.
IS_NEW="false"
NPM_INFO="$(npm view "$PACKAGE_NAME" version --json --tag latest 2>/dev/null || true)"
if echo "$NPM_INFO" | jq -e '.error.code == "E404"' > /dev/null 2>&1; then
  LAST_VERSION=""
  IS_NEW="true"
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

# npm publishes a new package with a scope privately unless told otherwise, so a new one is published publicly. A
# package.json with a publishConfig decides for itself: set its access there. No level is named for a package npm has,
# because that would change who may see it. Trusted publishing cannot create a package, so there an E404 is one that npm
# does not show.
ACCESS=""
if [[ "$IS_NEW" == "true" && "$LOGIN" == "token" && "$(jq -r '.publishConfig' ./package.json)" == "null" &&
  "$(npm config get access)" == "null" ]]; then
  ACCESS="public"
fi

# Trusted publishing needs a recent npm, installed beside the SDK rather than over the runner's.
npm install --prefix ../oidc/ npm@${publishNpmVersion}
"$(cd ../ && pwd)/oidc/node_modules/.bin/npm" publish --tag "$TAG" \${ACCESS:+--access "$ACCESS"}
`;
}
