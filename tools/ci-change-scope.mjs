#!/usr/bin/env node
// Decides whether a CI run is a release-please release PR that changes nothing but release files, so `ci.yml`
// runs only its cheap stage on it.
//
// A release PR bumps the version and writes the changelog on top of a `main` that already passed the whole
// pipeline, so re-running build, e2e, determinism and parity on it proves nothing new and costs ~45 minutes.
// The cheap stage (harness, formatting, wiki, lint, typecheck) still runs, and so still covers the bumped
// version constant. Anything else in the diff, or any other branch, gets the whole pipeline as before.
//
// Usage (in CI): HEAD_REF=<branch> BASE_REF=<base branch> node tools/ci-change-scope.mjs
// It compares the checkout's HEAD with `origin/<BASE_REF>` (the job checks out with `fetch-depth: 0`, so every
// branch is there) and appends `release-only=true|false` to
// `$GITHUB_OUTPUT` (or prints it when that is unset).

import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

/** The branch prefix release-please opens its release PRs from (`release-please--branches--main--…`). */
export const releasePleaseBranchPrefix = 'release-please--';

/**
 * The only files a release PR changes (`release-please-config.json`: the `simple` release type writes
 * `version.txt` and `CHANGELOG.md`, the manifest records the version, and `extra-files` names the constant).
 */
export const releaseOnlyFiles = [
  '.release-please-manifest.json',
  'CHANGELOG.md',
  'version.txt',
  'packages/core/src/constants/stainlex-version.constant.ts',
];

/**
 * Whether a change is a release PR touching release files only.
 *
 * @param {string} branch - the PR's head branch, or the branch a dispatched run is on.
 * @param {readonly string[]} changedFiles - the paths the branch changes against its base.
 * @returns {boolean} `true` only for a release-please branch whose every changed path is a release file; an
 *   empty diff is not a release (nothing to release), so it gets the whole pipeline.
 */
export function isReleaseOnlyChange(branch, changedFiles) {
  if (!branch.startsWith(releasePleaseBranchPrefix) || changedFiles.length === 0) return false;
  return changedFiles.every((path) => releaseOnlyFiles.includes(path));
}

/**
 * Reads the diff against the base branch and writes the step output.
 */
function main() {
  const branch = process.env.HEAD_REF ?? '';
  const base = process.env.BASE_REF || 'main';
  const changedFiles = execFileSync('git', ['diff', '--name-only', `origin/${base}...HEAD`], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter((path) => path !== '');
  const line = `release-only=${String(isReleaseOnlyChange(branch, changedFiles))}`;
  console.log(`${branch}: ${changedFiles.length} changed file(s); ${line}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
