import { mcpServerPackageDirectory, mcpServerPublishDirectory } from '@stainlex/sdk-model';

import { npmPublishWorkflowPath, npmTokenVariable } from './npm-publish.constant.js';

/** Where the script that attaches files to a GitHub release is written (M9 task 757; stainlex's own name). */
export const uploadReleaseAssetsScriptPath = 'bin/upload-release-assets';

/** Where the release doctor's check of the npm packages is written (M9 task 757; stainlex's own name). */
export const checkNpmPackagesScriptPath = 'bin/check-npm-packages';

/**
 * The text of `bin/upload-release-assets <folder>`: attaches every file of the folder to this version's GitHub release.
 *
 * @remarks
 * - The release is the one that started the workflow (`RELEASE_TAG`), or, when a person runs it, the one tagged with
 *   the version in `package.json`, with or without a `v`: the two tags a release can have
 *   (`ReleasePublicationService`).
 * - An asset that is there is left alone, so a second run adds only what is missing and a file people have downloaded
 *   does not change. GitHub keeps an entry in the state `starter` for an upload that broke off; `--clobber` replaces it.
 * - The tag and the file names are only ever quoted arguments, and `gh` reads its token from the environment.
 */
export const uploadReleaseAssetsScript = `#!/usr/bin/env bash

# Attaches every file of a folder to the GitHub release of this version.
# Usage: bash ./${uploadReleaseAssetsScriptPath} <folder>

set -euo pipefail

FILES=("$1"/*)
if [[ ! -f "\${FILES[0]}" ]]; then
  echo "ERROR: there is no file to upload in $1" >&2
  exit 1
fi

# The release that started the workflow. A run by hand has none, so it is found by the version.
TAG="\${RELEASE_TAG:-}"
if [[ -z "$TAG" ]]; then
  VERSION="$(jq -r -e '.version' ./package.json)"
  for CANDIDATE in "v$VERSION" "$VERSION"; do
    if gh release view "$CANDIDATE" > /dev/null 2>&1; then
      TAG="$CANDIDATE"
      break
    fi
  done
fi
if [[ -z "$TAG" ]]; then
  echo "ERROR: there is no GitHub release for version $VERSION" >&2
  exit 1
fi

# A file whose upload finished is left alone, so running this twice succeeds and changes nothing.
UPLOADED="$(gh release view "$TAG" --json assets --jq '.assets[] | select(.state == "uploaded") | .name')"
for FILE in "\${FILES[@]}"; do
  if grep -Fxq -- "$(basename "$FILE")" <<< "$UPLOADED"; then
    echo "$FILE is on the release already; nothing to upload."
  elif ! gh release upload "$TAG" "$FILE" --clobber; then
    echo "ERROR: $FILE could not be attached to the release $TAG. If this repository has immutable releases on, GitHub takes no file after a release is published: turn that off in the repository's settings before the next release." >&2
    exit 1
  fi
done
`;

/**
 * The text of `bin/check-npm-packages <folder>...`: what npm would refuse a release for, one line per problem.
 *
 * @remarks
 * - With `NPM_TOKEN`, the token must be accepted, and each name must be free or one its user may publish. npm answers
 *   the question who may write only to those who may, so the public list of maintainers is asked next.
 * - Without a token the release uses trusted publishing, which is set up in a package's own settings, so a package
 *   that is not on npm yet needs one publish by hand. That the trusted publisher itself is set up cannot be asked.
 *   A new one may only stage a package unless `npm publish` is allowed as well, and it ends when nothing is published
 *   within two days (https://docs.npmjs.com/trusted-publishers, read 2026-12-26).
 * - Names are read from each `package.json` when it runs, so no text of the config is in the script.
 * - The npm config file holds a reference that npm expands, never the token, and it is deleted at the end.
 */
export const checkNpmPackagesScript = `#!/usr/bin/env bash

# Checks that a release can publish the package in each of the given folders to npm.
# Usage: bash ./${checkNpmPackagesScriptPath} <folder>...

set -euo pipefail

FAILED=0
problem() {
  echo "$1" >&2
  FAILED=1
}

NPM_USER=""
if [[ -n "\${${npmTokenVariable}:-}" ]]; then
  # The file holds a reference that npm expands, never the token itself.
  NPM_CONFIG_USERCONFIG="$(mktemp)"
  export NPM_CONFIG_USERCONFIG
  trap 'rm -f "$NPM_CONFIG_USERCONFIG"' EXIT
  echo '//registry.npmjs.org/:_authToken=\${${npmTokenVariable}}' > "$NPM_CONFIG_USERCONFIG"
  if ! NPM_USER="$(npm whoami 2>/dev/null)"; then
    problem "npm did not accept the ${npmTokenVariable} secret. Set one that has not expired and may publish."
    exit 1
  fi
fi

# Whether the token's user may publish the package $1, whose maintainers are $2.
may_publish() {
  local ACCESS
  ACCESS="$(npm access list collaborators "$1" "$NPM_USER" --json 2>/dev/null || true)"
  if [[ "$(echo "$ACCESS" | jq -r --arg user "$NPM_USER" '.[$user] // "none"' 2>/dev/null)" == "read-write" ]]; then
    return 0
  fi
  echo "$2" | jq -e --arg user "$NPM_USER" 'any(.[]?; split(" ")[0] == $user)' > /dev/null 2>&1
}

for FOLDER in "$@"; do
  NAME="$(jq -r -e '.name' "$FOLDER/package.json")"
  MAINTAINERS="$(npm view "$NAME" maintainers --json 2>/dev/null || true)"
  if echo "$MAINTAINERS" | jq -e '.error.code == "E404"' > /dev/null 2>&1; then
    if [[ -z "$NPM_USER" ]]; then
      PUBLISH_FOLDER="$FOLDER"
      if [[ "$FOLDER" == "${mcpServerPackageDirectory}" ]]; then
        # The folder the build fills: the package beside it is private.
        PUBLISH_FOLDER="${mcpServerPublishDirectory}"
      fi
      problem "$NAME is not on npm yet, and trusted publishing is set up in the settings of a package that is. Publish it once by hand: run 'bash ./scripts/bootstrap' and 'bash ./scripts/build-all', then 'npm publish --tag latest --access=<public or restricted>' in $PUBLISH_FOLDER, the SDK first. Then add this repository and ${npmPublishWorkflowPath.split('/').at(-1) ?? ''} as its trusted publisher, and allow 'npm publish' there. Release within two days of that, because npm drops a trusted publisher that has not published by then."
    fi
  elif [[ -z "$MAINTAINERS" ]] || echo "$MAINTAINERS" | jq -e '.error' > /dev/null 2>&1; then
    problem "npm did not say whether $NAME exists. Run this again."
  elif [[ -n "$NPM_USER" ]] && ! may_publish "$NAME" "$MAINTAINERS"; then
    problem "$NAME is on npm already, and $NPM_USER, whose token this is, may not publish it. Choose another package name, or a token of someone who may."
  fi
done

exit "$FAILED"
`;
