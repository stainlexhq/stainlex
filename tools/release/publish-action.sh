#!/usr/bin/env bash
# Publishes the built GitHub Action (F40): commits `apps/action/dist` as the root tree of the branch `action-dist`, and
# tags that commit `action-v<version>`, so a workflow names `uses: stainlexhq/stainlex/<mode>@action-v<version>` and
# finds `<mode>/action.yml`. It also moves the tag `action-v<major>` to the commit, for users who want every new version.
# The names never start with `v`, whose tags start `release.yml`.
#
#   tools/release/publish-action.sh <dist directory> <version> [--dry-run]
#
# Run it in a checkout of the repository whose `origin` may be pushed to. It installs and builds nothing.
# - One atomic push: the branch and both tags, or none of them.
# - The branch only moves forward: each release's parent is the one before. `action-v<version>` is never moved. The one ref
#   that is moved is `action-v<major>`, and only from the commit read here (`--force-with-lease`).
# - A run after one that had finished finds its tag with the same files and ends well; other files are refused.
set -euo pipefail

if [[ $# -lt 2 || $# -gt 3 || ( $# -eq 3 && "$3" != '--dry-run' ) ]]; then
  echo "Usage: $0 <dist directory> <version> [--dry-run]" >&2
  exit 2
fi
dist="$(cd "$1" && pwd)"
version="$2"
dry_run="${3:-}"

if [[ ! "${version}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "The version '${version}' is not MAJOR.MINOR.PATCH." >&2
  exit 1
fi
tag="action-v${version}"
moving_tag="action-v${version%%.*}"
if ! grep -rqF "@${tag}" "${dist}/workflows"; then
  echo "${dist}/workflows names no @${tag}: this dist/ was built at another version." >&2
  exit 1
fi

# Prints the commit a ref of `origin` is on, or nothing when `origin` has no such ref. Another failure stops the script.
read_remote_ref() {
  git ls-remote origin "$1" | cut -f 1
}

# The tree is written to an index of its own, so the checkout's index, files and ignore rules are untouched.
index_directory="$(mktemp -d)"
trap 'rm -rf "${index_directory}"' EXIT
export GIT_INDEX_FILE="${index_directory}/index"
git -c core.autocrlf=false --work-tree="${dist}" add --all --force .
tree="$(git write-tree)"
unset GIT_INDEX_FILE

published="$(read_remote_ref "refs/tags/${tag}")"
if [[ -n "${published}" ]]; then
  git fetch --quiet --no-tags --depth 1 origin "refs/tags/${tag}"
  if [[ "$(git rev-parse 'FETCH_HEAD^{tree}')" == "${tree}" ]]; then
    echo "${tag} is published already, with the same files."
    exit 0
  fi
  echo "${tag} is published already, with other files. A published version never changes." >&2
  exit 1
fi

parent="$(read_remote_ref refs/heads/action-dist)"
if [[ -n "${parent}" ]]; then
  git fetch --quiet --no-tags --depth 1 origin refs/heads/action-dist
fi
moving_from="$(read_remote_ref "refs/tags/${moving_tag}")"
source_commit="$(git rev-parse HEAD)"
export GIT_AUTHOR_NAME='github-actions[bot]'
export GIT_AUTHOR_EMAIL='41898282+github-actions[bot]@users.noreply.github.com'
export GIT_COMMITTER_NAME="${GIT_AUTHOR_NAME}"
export GIT_COMMITTER_EMAIL="${GIT_AUTHOR_EMAIL}"
commit="$(git commit-tree "${tree}" ${parent:+-p "${parent}"} -m "action: ${version} from ${source_commit}")"

git push --atomic ${dry_run:+--dry-run} \
  --force-with-lease="refs/tags/${moving_tag}:${moving_from}" \
  origin \
  "${commit}:refs/heads/action-dist" \
  "${commit}:refs/tags/${tag}" \
  "${commit}:refs/tags/${moving_tag}"
echo "${dry_run:+Dry run: }${tag} and ${moving_tag} are ${commit}."
