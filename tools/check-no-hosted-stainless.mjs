#!/usr/bin/env node
// Fails the build if a hosted-Stainless identifier appears in product source.
//
// Stainlex is local-first with no hosted service and no telemetry (P8), and it ships code that ends
// up in other people's SDKs. A `stainless-sdks` registry, a `pkg.stainless.com` URL, a
// `STAINLESS_API_KEY` or the `stainless-app[bot]` author would couple that output to a service that
// no longer exists. Prose and review would not survive a year of pressure, so a grep does.
//
// `X-Stainless-*` header names are wire-protocol parity (F18) and are deliberately not in the list,
// so they pass without any allow-list entry.
//
// Scope is `packages/` and `apps/`, which is product source. `wiki/` documents these names on
// purpose, `test/fixtures/` holds a deliberate leak for this checker's own spec, and `tools/` has to
// name the terms in order to look for them — none of the three is ever walked.
//
// One path is exempt from the scan: `packages/<package>/src/constants/hosted-stainless-identifiers.constant.ts`.
// Phase 2 features (adopt, migrate, the GitHub action) must DETECT these identifiers in other people's
// repositories, so one constants file in the whole repository keeps them. The pattern
// matches one path segment for the package, so a nested package or any other directory is not exempt.
// Output scanning (`--sdk-output`) never exempts anything.
//
// With `--sdk-output`, the root is a generated SDK instead of this repository. Emitted output must be
// free of these identifiers too (conventions §3), and an SDK has no `packages/` or `apps/`, so its
// whole tree is scanned.
//
// Usage: node tools/check-no-hosted-stainless.mjs [--root <dir>] [--sdk-output]
//   (default root: the repository)
// Output: one `<relative path>: contains '<identifier>'` line per hit on stdout; exit 1 if any.

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { resolveProjectRoot, toRelativePath, walk } from './lib/source-walk.mjs';

const projectRoot = resolveProjectRoot();

const scannedDirectories = process.argv.includes('--sdk-output') ? ['.'] : ['packages', 'apps'];
// `.fixtures` holds the git-ignored conformance SDKs built by the pipeline (D78); generated output is
// checked with `--sdk-output`, not as product source.
const skippedDirectories = new Set(['node_modules', 'dist', 'coverage', '.fixtures']);

/**
 * Identifiers that mean the hosted Stainless service, matched case-insensitively as substrings: the one list
 * every scan uses, `--sdk-output` included (P8, D179). Bare `stainless.com` is not here, because a user's own
 * homepage or config schema URL names it; `@stainless-api/docs` is, which as a substring also covers
 * `@stainless-api/docs-ui` and `docs-search`, while a user's own `@stainless-api/` package scope stays allowed.
 */
const hostedIdentifiers = [
  'stainless-sdks',
  'pkg.stainless.com',
  'stainless_api_key',
  'stainless-app[bot]',
  'api.stainless.com',
  'stlmcp.com',
  'vscode.stainless.com',
  'stldocs.app',
  '@stainless/sdk-json',
  '@stainless-api/docs',
];

/** The one source path that may hold hosted identifiers on purpose. */
const allowedSourcePath =
  /^packages\/[^/]+\/src\/constants\/hosted-stainless-identifiers\.constant\.ts$/;
const isSdkOutput = process.argv.includes('--sdk-output');

const violations = [];
const allowedFiles = [];

for (const directory of scannedDirectories) {
  for await (const absolutePath of walk(join(projectRoot, directory), skippedDirectories)) {
    const buffer = await readFile(absolutePath);

    // A NUL byte means a binary file (an image, an archive) — nothing to read as text.
    if (buffer.includes(0)) {
      continue;
    }

    const path = toRelativePath(projectRoot, absolutePath);

    if (!isSdkOutput && allowedSourcePath.test(path)) {
      allowedFiles.push(path);
      continue;
    }

    const text = buffer.toString('utf8').toLowerCase();

    for (const identifier of hostedIdentifiers) {
      if (text.includes(identifier)) {
        violations.push(`${path}: contains '${identifier}'`);
      }
    }
  }
}

// Exactly one file in the repository may hold the identifiers, so a second match is a violation even
// though each one is individually on the allowed path.
if (allowedFiles.length > 1) {
  violations.push(
    `more than one allowed hosted-identifiers file, only one may exist: ${allowedFiles.join(', ')}`,
  );
}

if (violations.length > 0) {
  console.log(violations.join('\n'));
  console.log(
    `\n${violations.length} hosted-Stainless identifier(s) in product source. Stainlex has no hosted service (P8).`,
  );
  process.exit(1);
}

console.log('No hosted-Stainless identifiers in product source.');
