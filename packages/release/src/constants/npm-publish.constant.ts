import { mcpServerPackageDirectory, mcpServerPublishDirectory } from '@stainlex/sdk-model';

import type { INpmPublishStepWords } from '../interfaces/i-npm-publish-step-words.js';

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
 * The per-package steps of `bin/publish-npm`: read the name and version, skip a version already on the registry, pick the
 * dist-tag and the access level, and publish with a recent npm.
 *
 * @param words - what differs between the SDK alone and one with an MCP server.
 */
function buildPackagePublishSteps({
  manifest,
  viewOptions,
  lastVersionSteps,
  accessSteps,
  publishSteps,
}: INpmPublishStepWords): string {
  return `# The name and version this release publishes.
PACKAGE_NAME="$(jq -r -e '.name' ${manifest})"
VERSION="$(jq -r -e '.version' ${manifest})"

# A version already on the registry is not published again, so running this twice succeeds.
if [[ "$(npm view "$PACKAGE_NAME@$VERSION" version${viewOptions} 2>/dev/null || true)" == "$VERSION" ]]; then
  echo "$PACKAGE_NAME@$VERSION is already on the registry; nothing to publish."
  exit 0
fi

${lastVersionSteps}

# The dist-tag: a pre-release (alpha, beta, rc) is tagged with its word once a stable version is
# published, so it does not become latest. Otherwise the tag is latest.
TAG="latest"
if [[ "$VERSION" =~ -([a-zA-Z]+) ]]; then
  PRERELEASE_WORD="\${BASH_REMATCH[1]}"
  if [[ -n "$LAST_VERSION" && ! "$LAST_VERSION" =~ -([a-zA-Z]+) ]]; then
    TAG="$PRERELEASE_WORD"
  fi
fi

${accessSteps}

${publishSteps}`;
}

/** The words for an SDK alone: the package in the script's own directory. */
const rootPackageWords: INpmPublishStepWords = {
  manifest: './package.json',
  viewOptions: '',
  lastVersionSteps: `# The last published version, by the latest tag whatever tag the npm config names. A package never published answers with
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
fi`,
  accessSteps: `# npm publishes a new package with a scope privately unless told otherwise, so a new one is published publicly. A
# package.json with a publishConfig decides for itself: set its access there. No level is named for a package npm has,
# because that would change who may see it. Trusted publishing cannot create a package, so there an E404 is one that npm
# does not show.
ACCESS=""
if [[ "$IS_NEW" == "true" && "$LOGIN" == "token" && "$(jq -r '.publishConfig' ./package.json)" == "null" &&
  "$(npm config get access)" == "null" ]]; then
  ACCESS="public"
fi`,
  publishSteps: `# Trusted publishing needs a recent npm, installed beside the SDK rather than over the runner's.
npm install --prefix ../oidc/ npm@${publishNpmVersion}
"$(cd ../ && pwd)/oidc/node_modules/.bin/npm" publish --tag "$TAG" \${ACCESS:+--access "$ACCESS"}`,
};

/**
 * The words for one package of an SDK with a server: the folder, the last version and the level of `publish_package`, then
 * npm's options.
 */
const folderPackageWords: INpmPublishStepWords = {
  manifest: '"$FOLDER/package.json"',
  viewOptions: ' "$@"',
  lastVersionSteps: `IS_NEW="false"
if [[ "$LAST_VERSION" == "new" ]]; then
  LAST_VERSION=""
  IS_NEW="true"
fi`,
  accessSteps: `# No level is named for a package npm has, because that would change who may see it. "keep" also stops npm from
# taking one from its config.
if [[ "$ACCESS" == "keep" ]]; then
  set -- --no-access "$@"
elif [[ "$IS_NEW" == "true" && -n "$ACCESS" ]]; then
  set -- --access "$ACCESS" "$@"
fi`,
  publishSteps: `"$PUBLISH_NPM" publish "$FOLDER" --tag "$TAG" "$@"`,
};

/**
 * The part of `bin/publish-npm` that decides, before anything is published, where the MCP server goes and who may see it
 * (F39, R85, R94). A server that npm could not take, or that would be more visible than its SDK, is left out, and the SDK
 * is published.
 *
 * @remarks
 * - **The registry is the SDK's.** npm itself says where a publish goes, in a dry run, so every config file and
 *   `publishConfig` counts as it does for the publish. The server is published from the SDK's root as well, where npm reads
 *   the root's `.npmrc` and the token in it: the file is never copied to the folder that is packed.
 * - **The level of a new server is the SDK's.** A level the SDK's `publishConfig` or the npm config names is the one npm
 *   gives the SDK, new or not (https://docs.npmjs.com/cli/v11/using-npm/config, `access`, read 2026-12-26). Else a new SDK
 *   is public by this script, or, with a scope and a `publishConfig`, private by npm's default; and the registry is asked
 *   about one it has. A server the registry has keeps its level, and a user's own level for the server wins.
 * - `npm access get status <package> --json` prints `{"<package>":"public"}` or `"private"`
 *   (https://docs.npmjs.com/cli/v11/commands/npm-access, read 2026-12-26, names the command; its output is that of npm
 *   11.6.2's `lib/commands/access.js`). A registry other than npmjs may not answer it.
 * - npm refuses a private package without a scope, so a server that would be one is left out.
 * - **The registry is asked once what it has of each package,** and `ask_last_version` alone reads the answer. Trusted
 *   publishing cannot create a package, and its login may not see a private one, so there a server that the registry does
 *   not show is published only at the level its own `package.json` names, and is left out without one. Else a token in an
 *   `.npmrc` would create it with no level checked.
 * - The options that name the registry are the script's own arguments, `$@`: bash 3.2 fails on an empty array under `-u`.
 */
const serverPublishSteps = `
SERVER_FOLDER="./${mcpServerPublishDirectory}"
SERVER_SOURCE="./${mcpServerPackageDirectory}/package.json"
SDK_NAME="$(jq -r -e '.name' ./package.json)"
SERVER_NAME="$(jq -r -e '.name' "$SERVER_FOLDER/package.json")"

# Prints the registry npm would publish a folder to. A dry run publishes nothing.
find_registry() {
  { "$PUBLISH_NPM" publish "$@" --tag latest --dry-run --force --ignore-scripts --loglevel=notice --color=false 2>&1 || true; } |
    sed -n 's/^.*Publishing to \\([^ ]*\\) with tag .*$/\\1/p'
}

# Asks the registry, once, what it has of a package. Prints the last version, by the latest tag whatever tag the npm config
# names, or "new" for its E404. Any other answer, or none, stops the release: nothing is published yet.
ask_last_version() {
  NAME="$1"
  shift
  NPM_INFO="$(npm view "$NAME" version --json --tag latest "$@" 2>/dev/null || true)"
  ANSWER="$(echo "$NPM_INFO" | jq -r 'if type == "string" then . elif .error.code == "E404" then "new" else empty end' || true)"
  if [[ -z "$ANSWER" ]]; then
    REASON="$(echo "$NPM_INFO" | jq -r '.error | [.code, .summary] | map(strings) | join(": ")' 2>/dev/null | tr '\\n' ' ' || true)"
    echo "ERROR: the registry did not say whether it has $NAME. Nothing was published. Release again when it answers. npm view said: \${REASON:-\${NPM_INFO:-nothing}}" >&2
    exit 1
  fi
  echo "$ANSWER"
}

# The server goes to the registry of the SDK, whatever the scopes of the two names. npm joins an option given twice. The
# options are kept as the arguments of this script; there are none when the dry run does not name one address to use.
SDK_REGISTRY="$(find_registry .)"
set --
if [[ "$SDK_REGISTRY" =~ ^https?://[^[:space:]*]+$ ]]; then
  set -- "--registry=$SDK_REGISTRY"
  for NAME in "$SDK_NAME" "$SERVER_NAME"; do
    if [[ "$NAME" == @*/* && " $* " != *" --\${NAME%%/*}:registry="* ]]; then
      set -- "$@" "--\${NAME%%/*}:registry=$SDK_REGISTRY"
    fi
  done
fi
if jq -e '.publishConfig // {} | keys | any(endswith("registry"))' "$SERVER_SOURCE" > /dev/null; then
  SERVER_REGISTRY="$(find_registry "$SERVER_FOLDER")"
else
  SERVER_REGISTRY="$(find_registry "$SERVER_FOLDER" "$@")"
fi

# What the registry has, and whether the server is left out: all of it is decided before the SDK is published.
SDK_LAST_VERSION="$(ask_last_version "$SDK_NAME" "$@")"
SERVER_LAST_VERSION=""
LEFT_OUT=""
SERVER_ACCESS=""
if [[ $# == 0 ]]; then
  LEFT_OUT="a dry run of npm did not name one registry for $SDK_NAME, or named one with a password in its address, so the server's cannot be the same for sure. Run 'npm publish . --dry-run' in the SDK's root to see what npm says"
elif [[ -z "$SERVER_REGISTRY" ]]; then
  LEFT_OUT="a dry run of npm did not name a registry for it. Run 'npm publish $SERVER_FOLDER --dry-run' in the SDK's root to see what npm says"
elif [[ "\${SERVER_REGISTRY%/}" != "\${SDK_REGISTRY%/}" ]]; then
  LEFT_OUT="it goes where $SDK_NAME goes, and npm names '$SDK_REGISTRY' for that and '$SERVER_REGISTRY' for the server. Name one registry for both"
else
  SERVER_LAST_VERSION="$(ask_last_version "$SERVER_NAME" "$@")"
  LEVEL="$(jq -r '.publishConfig.access' "$SERVER_SOURCE")"
  if [[ "$LEVEL" != "null" && "$LEVEL" != "public" && "$LEVEL" != "restricted" ]]; then
    LEFT_OUT="publishConfig.access in $SERVER_SOURCE is '$LEVEL', which npm does not know. Set it to public or restricted"
  elif [[ "$SERVER_LAST_VERSION" == "new" && "$LOGIN" == "oidc" ]]; then
    # It may be there and private, which this login cannot see. Only the level its own package.json names is no guess.
    SERVER_ACCESS="$LEVEL"
    if [[ "$LEVEL" == "null" ]]; then
      LEFT_OUT="the registry does not show it to this job, so who may see it is not known. If it is on the registry, set publishConfig.access in $SERVER_SOURCE to public or restricted, or give the .npmrc in the SDK's root a token that may read it. If it is not, publish it once with a token: trusted publishing cannot create a package"
    fi
  fi
fi
if [[ -z "$LEFT_OUT" ]]; then
  # A new server is never more visible than the SDK. Its own package.json wins when it names a level.
  CONFIG_LEVEL="$(npm config get access)"
  if [[ "$LEVEL" == "null" && "$SERVER_LAST_VERSION" == "new" ]]; then
    LEVEL="$(jq -r '.publishConfig.access' ./package.json)"
    if [[ "$LEVEL" == "null" ]]; then
      LEVEL="$CONFIG_LEVEL"
    fi
    if [[ "$LEVEL" == "null" && "$SDK_LAST_VERSION" == "new" ]]; then
      LEVEL="restricted"
      if [[ "$SDK_NAME" != @*/* || "$(jq -r '.publishConfig' ./package.json)" == "null" ]]; then
        LEVEL="public"
      fi
    elif [[ "$LEVEL" == "null" ]]; then
      LEVEL="$({ npm access get status "$SDK_NAME" --json "$@" 2>/dev/null || true; } | jq -r --arg name "$SDK_NAME" '.[$name]' || true)"
    fi
    if [[ "$LEVEL" == "private" ]]; then
      LEVEL="restricted"
    elif [[ "$LEVEL" != "public" && "$LEVEL" != "restricted" ]]; then
      echo "ERROR: $SDK_REGISTRY did not say whether $SDK_NAME is public or private, so who may see the new package $SERVER_NAME is yours to say. Nothing was published. Add \\"publishConfig\\": { \\"access\\": \\"restricted\\" } to $SERVER_SOURCE, or \\"public\\" if everyone may see it, and release again. The server goes to the registry of the SDK in both cases." >&2
      exit 1
    fi
    SERVER_ACCESS="$LEVEL"
  elif [[ "$LEVEL" == "null" ]]; then
    LEVEL="$CONFIG_LEVEL"
    SERVER_ACCESS="keep"
  fi
  if [[ "$SERVER_NAME" != @*/* && ( "$LEVEL" == "restricted" || "$LEVEL" == "private" ) ]]; then
    LEFT_OUT="it would have to be private, as $SDK_NAME is, and npm has no private packages without a scope. Give it a name with a scope: mcp_server.package_name in your stainlex.yml"
  fi
fi
if [[ -n "$LEFT_OUT" ]]; then
  echo "\${GITHUB_ACTIONS:+::warning::}The MCP server $SERVER_NAME is not published to npm: $LEFT_OUT. $SDK_NAME is published without it."
fi

# npm publishes a new package with a scope privately unless told otherwise, so a new SDK is published publicly, unless its
# publishConfig or the npm config decides. Trusted publishing cannot create a package.
SDK_ACCESS=""
if [[ "$LOGIN" == "token" && "$(jq -r '.publishConfig' ./package.json)" == "null" && "$(npm config get access)" == "null" ]]; then
  SDK_ACCESS="public"
fi
`;

/**
 * Builds the text of `bin/publish-npm`.
 *
 * @param buildCommand - how the SDK's package manager runs its `build` script, e.g. `pnpm run build`.
 * @param hasMcpServer - whether the SDK has an MCP server, whose package is published after the SDK's.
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
 * - an MCP server goes to the registry of its SDK, with its level, or is left out ({@link serverPublishSteps}, R94);
 * - a `package.json` without a `repository` gets the publishing one, for this publish only;
 * - the token is never printed or written to disk: tracing is off while it is handled, and the npm
 *   config holds the literal reference `${NPM_TOKEN}`, which npm expands when it reads the file.
 *   `hy-ts :3-6` traces the block under `set -eux` and writes the token itself;
 * - `pipefail` beside `-eux`, where `hy-ts :3` sets `-eux` alone.
 */
export function buildNpmPublishScript(buildCommand: string, hasMcpServer = false): string {
  const header = `#!/usr/bin/env bash

set -euxo pipefail

${npmLoginSteps}

# Trusted publishing refuses a package whose \`repository\` is not the one that publishes it, so a package.json without
# one gets this repository's.
if [[ -n "\${GITHUB_REPOSITORY:-}" && "$(jq -r '.repository' ./package.json)" == "null" ]]; then
  npm pkg set repository.type=git "repository.url=git+$GITHUB_SERVER_URL/$GITHUB_REPOSITORY.git"
fi

${buildCommand}
`;
  if (!hasMcpServer) {
    return `${header}
${buildPackagePublishSteps(rootPackageWords)}
`;
  }
  const publishPackage = buildPackagePublishSteps(folderPackageWords)
    .split('\n')
    .map((line) => (line === '' ? line : `  ${line}`))
    .join('\n');
  return `${header}
# Trusted publishing needs a recent npm, installed beside the SDK rather than over the runner's.
npm install --prefix ../oidc/ npm@${publishNpmVersion}
PUBLISH_NPM="$(cd ../ && pwd)/oidc/node_modules/.bin/npm"
${serverPublishSteps}
# Publishes the package of a folder, in a subshell, so its \`exit\` stays there. The second word is its last version, or
# "new", the third the access level of a new package or "keep", and the others are options of npm. npm
# runs in the SDK's root, so the .npmrc there counts for every package.
publish_package() {
  FOLDER="$1"
  LAST_VERSION="$2"
  ACCESS="$3"
  shift 3
${publishPackage}
}

(publish_package . "$SDK_LAST_VERSION" "$SDK_ACCESS" "$@")
if [[ -z "$LEFT_OUT" ]]; then
  (publish_package "$SERVER_FOLDER" "$SERVER_LAST_VERSION" "$SERVER_ACCESS" "$@")
fi
`;
}
