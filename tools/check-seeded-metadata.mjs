#!/usr/bin/env node
// Fails when the seeded pnpm cache holds a package that the release-age rule cannot date (R86): an offline install would
// take its newest version, whatever its age. CI runs it after the last seed, before the cache is used or saved.
//
// Usage: node tools/check-seeded-metadata.mjs <pnpm cache directory>

import process from 'node:process';

import { listUndatedMetadata, readSeedCutoff } from './lib/seed-release-age.mjs';

const [cacheDirectory = ''] = process.argv.slice(2);
const cutoff = readSeedCutoff(cacheDirectory);
const problems =
  cutoff === null
    ? [`'${cacheDirectory}' has no record of when it was seeded`]
    : listUndatedMetadata(cacheDirectory, cutoff).map(
        (path) =>
          `${path} has no publish times, and the package changed after ${cutoff.toISOString()}`,
      );
if (problems.length > 0) {
  console.error(`The seeded pnpm cache is not safe to install from:\n  ${problems.join('\n  ')}`);
  process.exitCode = 1;
}
